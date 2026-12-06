import {
  type AiAgentRuntimeConfig,
  type AiConversationMessage,
  type AvailableMcpTool,
  runCopilotDraft,
  runSupportTurn,
  validateMcpToolArguments
} from '@subiza/ai'
import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  aiAgents,
  aiUsageLedger,
  and,
  asc,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  mcpServers,
  mcpToolApprovals,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiAgentDto,
  type AiTrace,
  type AiUsageDto,
  type AiUsageLedgerEntryDto,
  type CopilotDraftInput,
  type CopilotDraftOutput,
  generateUuidV7,
  type ManagedAiStatusDto,
  type McpGuardrailRule,
  type PublicWorkspaceAiConfig,
  type RequestedToolCall,
  safeParsePublicId,
  toPublicId,
  type UpsertAiAgentInput,
  type UpsertWorkspaceAiConfigInput,
  type WorkspaceAiConfig,
  workspaceAiConfigSchema
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { dispatchOutboundEmailReply } from '../channels/service'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { searchKnowledgeBase } from '../knowledge/service'
import { createMcpApprovalRequest, executeMcpTool, policyForTool } from '../mcp/service'
import { requireWorkspaceAccess } from '../workspaces/service'
import { resolveEffectiveWorkspaceAi } from './managed-runtime'

function _iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null
}

function encryptJson({
  payload,
  workspaceId,
  keyConfig
}: {
  payload: unknown
  workspaceId: string
  keyConfig: KeyRingConfig
}): string {
  return encryptSecret({ plaintext: JSON.stringify(payload), workspaceId, keyConfig })
}

function decryptJson<T>({
  ciphertext,
  workspaceId,
  keyConfig
}: {
  ciphertext: string
  workspaceId: string
  keyConfig: KeyRingConfig
}): T {
  return JSON.parse(decryptSecret({ ciphertext, workspaceId, keyConfig })) as T
}

function mapAgent(row: typeof aiAgents.$inferSelect): AiAgentDto {
  return {
    id: toPublicId('aiAgent', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    autonomyMode: row.autonomyMode as AiAgentDto['autonomyMode'],
    routerModel: row.routerModel,
    agentModel: row.agentModel,
    copilotModel: row.copilotModel,
    confidenceThreshold: row.confidenceThreshold,
    systemPrompt: row.systemPrompt,
    piiRedactionEnabled: row.piiRedactionEnabled,
    topicRules: row.topicRulesJson,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function publicConfig(config: WorkspaceAiConfig): PublicWorkspaceAiConfig {
  const provider = (
    value:
      | { apiKey?: string | undefined; baseUrl?: string | undefined; enabled: boolean }
      | undefined
  ) => ({
    configured: Boolean(value?.apiKey || value?.baseUrl),
    enabled: value?.enabled ?? false,
    baseUrl: value?.baseUrl ?? null
  })
  return {
    providers: {
      gateway: provider(config.providers.gateway),
      openai: provider(config.providers.openai),
      anthropic: provider(config.providers.anthropic),
      gemini: provider(config.providers.gemini),
      openrouter: provider(config.providers.openrouter),
      ollama: provider(config.providers.ollama),
      vllm: provider(config.providers.vllm)
    }
  }
}

async function readWorkspaceAiPayload({
  dbClients,
  keyConfig,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
}): Promise<Record<string, unknown>> {
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [workspace] = await tx
      .select({ aiConfigEncrypted: workspaces.aiConfigEncrypted })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    return workspace ?? null
  })
  if (!row?.aiConfigEncrypted) return {}
  return decryptJson<Record<string, unknown>>({
    ciphertext: row.aiConfigEncrypted,
    workspaceId,
    keyConfig
  })
}

async function readWorkspaceAiConfig({
  dbClients,
  keyConfig,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
}): Promise<WorkspaceAiConfig> {
  const payload = await readWorkspaceAiPayload({ dbClients, keyConfig, workspaceId })
  return workspaceAiConfigSchema.parse({
    providers: (payload.providers as Record<string, unknown> | undefined) ?? {}
  })
}

async function firstAgent({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}): Promise<typeof aiAgents.$inferSelect | null> {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(aiAgents)
      .where(eq(aiAgents.workspaceId, workspaceId))
      .orderBy(asc(aiAgents.createdAt))
      .limit(1)
    return row ?? null
  })
}

export type AiServiceResult<T, S extends number = 400 | 403 | 404 | 409 | 422> =
  | { ok: true; data: T }
  | { ok: false; statusCode: S; error: string }

export async function getAiConfiguration({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'>
  workspaceId: string
  userId: string
}): Promise<
  AiServiceResult<
    { config: PublicWorkspaceAiConfig; agent: AiAgentDto | null; managed: ManagedAiStatusDto },
    403
  >
> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const [config, agent] = await Promise.all([
    readWorkspaceAiConfig({ dbClients, keyConfig, workspaceId }),
    firstAgent({ dbClients, workspaceId })
  ])
  const resolved = await resolveEffectiveWorkspaceAi({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    configuredAutonomyMode: (agent?.autonomyMode as AiAgentDto['autonomyMode']) ?? 'copilot_only',
    configuredModels: {
      routerModel: agent?.routerModel ?? 'gateway:google/gemini-2.5-flash',
      agentModel: agent?.agentModel ?? 'gateway:openai/gpt-4.1-mini',
      copilotModel: agent?.copilotModel ?? 'gateway:anthropic/claude-sonnet-4.5'
    }
  })

  return {
    ok: true,
    data: {
      config: publicConfig(config),
      agent: agent ? mapAgent(agent) : null,
      managed: resolved.managed
    }
  }
}

export async function upsertWorkspaceAiConfiguration({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'>
  workspaceId: string
  userId: string
  input: UpsertWorkspaceAiConfigInput
}): Promise<AiServiceResult<{ config: PublicWorkspaceAiConfig }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const resolved = await resolveEffectiveWorkspaceAi({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    configuredAutonomyMode: 'copilot_only',
    configuredModels: {
      routerModel: 'gateway:google/gemini-2.5-flash',
      agentModel: 'gateway:openai/gpt-4.1-mini',
      copilotModel: 'gateway:anthropic/claude-sonnet-4.5'
    }
  })
  if (resolved.managed.enabled && !resolved.managed.allowByokOverride) {
    return {
      ok: false,
      statusCode: 403,
      error: 'BYOK provider credentials are managed by Subiza Cloud for this workspace'
    }
  }

  const existingPayload = await readWorkspaceAiPayload({ dbClients, keyConfig, workspaceId })
  const existing = workspaceAiConfigSchema.parse({
    providers: (existingPayload.providers as Record<string, unknown> | undefined) ?? {}
  })
  const mergeProvider = (
    key: keyof WorkspaceAiConfig['providers']
  ): WorkspaceAiConfig['providers'][typeof key] => {
    const patch = input.providers[key]
    const current = existing.providers[key]
    if (!patch) return current
    return {
      enabled: patch.enabled,
      ...(patch.baseUrl !== undefined
        ? { baseUrl: patch.baseUrl }
        : current?.baseUrl !== undefined
          ? { baseUrl: current.baseUrl }
          : {}),
      ...(patch.teamIdOrSlug !== undefined
        ? { teamIdOrSlug: patch.teamIdOrSlug }
        : current?.teamIdOrSlug !== undefined
          ? { teamIdOrSlug: current.teamIdOrSlug }
          : {}),
      // Omitting apiKey preserves the existing secret; supplying one rotates it.
      ...(patch.apiKey !== undefined
        ? { apiKey: patch.apiKey }
        : current?.apiKey !== undefined
          ? { apiKey: current.apiKey }
          : {})
    } as WorkspaceAiConfig['providers'][typeof key]
  }

  const merged: WorkspaceAiConfig = {
    providers: {
      gateway: mergeProvider('gateway'),
      openai: mergeProvider('openai'),
      anthropic: mergeProvider('anthropic'),
      gemini: mergeProvider('gemini'),
      openrouter: mergeProvider('openrouter'),
      ollama: mergeProvider('ollama'),
      vllm: mergeProvider('vllm')
    }
  }

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(workspaces)
      .set({
        aiConfigEncrypted: encryptJson({
          payload: { ...existingPayload, providers: merged.providers },
          workspaceId,
          keyConfig
        }),
        updatedAt: new Date()
      })
      .where(eq(workspaces.id, workspaceId))
  )

  return { ok: true, data: { config: publicConfig(merged) } }
}

export async function upsertAiAgent({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'>
  workspaceId: string
  userId: string
  input: UpsertAiAgentInput
}): Promise<AiServiceResult<{ agent: AiAgentDto }, 400 | 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const resolved = await resolveEffectiveWorkspaceAi({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    configuredAutonomyMode: input.autonomyMode,
    configuredModels: {
      routerModel: input.routerModel,
      agentModel: input.agentModel,
      copilotModel: input.copilotModel
    }
  })

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(aiAgents)
      .where(eq(aiAgents.workspaceId, workspaceId))
      .orderBy(asc(aiAgents.createdAt))
      .limit(1)

    const isManagedLocked = resolved.managed.enabled && !resolved.managed.allowByokOverride
    const values = {
      name: input.name,
      autonomyMode: input.autonomyMode,
      routerModel: isManagedLocked
        ? (existing?.routerModel ?? resolved.managed.effectiveModels.router)
        : input.routerModel,
      agentModel: isManagedLocked
        ? (existing?.agentModel ?? resolved.managed.effectiveModels.supportAgent)
        : input.agentModel,
      copilotModel: isManagedLocked
        ? (existing?.copilotModel ?? resolved.managed.effectiveModels.copilot)
        : input.copilotModel,
      confidenceThreshold: input.confidenceThreshold,
      systemPrompt: input.systemPrompt,
      piiRedactionEnabled: input.piiRedactionEnabled,
      topicRulesJson: input.topicRules,
      updatedAt: new Date()
    }

    if (existing) {
      const [updated] = await tx
        .update(aiAgents)
        .set(values)
        .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, existing.id)))
        .returning()
      return updated ?? null
    }

    const [inserted] = await tx
      .insert(aiAgents)
      .values({ id: generateUuidV7(), workspaceId, ...values, createdAt: new Date() })
      .returning()
    return inserted ?? null
  })

  return row
    ? { ok: true, data: { agent: mapAgent(row) } }
    : { ok: false, statusCode: 400, error: 'Could not save AI agent' }
}

function mapUsage(row: typeof aiUsageLedger.$inferSelect): AiUsageLedgerEntryDto {
  return {
    id: toPublicId('aiUsage', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    conversationId: row.conversationId ? toPublicId('conversation', row.conversationId) : null,
    timelineEventId: row.timelineEventId ? toPublicId('event', row.timelineEventId) : null,
    provider: row.provider,
    model: row.model,
    tier: row.tier as AiUsageDto['tier'],
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cachedTokens: row.cachedTokens,
    estimatedCostUsd: row.estimatedCostUsd,
    latencyMs: row.latencyMs,
    billingSource: (row.billingSource as AiUsageDto['billingSource']) ?? 'byok',
    fallbackUsed: row.fallbackUsed,
    errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString()
  }
}

export async function listAiUsage({
  dbClients,
  workspaceId,
  userId,
  conversationId,
  limit
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  conversationId?: string | undefined
  limit: number
}): Promise<AiServiceResult<{ entries: AiUsageLedgerEntryDto[] }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const normalizedConversationId = conversationId
    ? safeParsePublicId('conversation', conversationId)
    : null
  if (conversationId && !normalizedConversationId) {
    return { ok: true, data: { entries: [] } }
  }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(aiUsageLedger)
      .where(
        and(
          eq(aiUsageLedger.workspaceId, workspaceId),
          ...(normalizedConversationId
            ? [eq(aiUsageLedger.conversationId, normalizedConversationId)]
            : [])
        )
      )
      .orderBy(desc(aiUsageLedger.createdAt))
      .limit(limit)
  )
  return { ok: true, data: { entries: rows.map(mapUsage) } }
}

async function loadRuntime({
  dbClients,
  keyConfig,
  env,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'>
  workspaceId: string
}) {
  const agentRow = await firstAgent({ dbClients, workspaceId })
  const configuredAutonomyMode =
    (agentRow?.autonomyMode as AiAgentRuntimeConfig['autonomyMode'] | undefined) ?? 'copilot_only'
  const configuredModels = {
    routerModel: agentRow?.routerModel ?? 'gateway:google/gemini-2.5-flash',
    agentModel: agentRow?.agentModel ?? 'gateway:openai/gpt-4.1-mini',
    copilotModel: agentRow?.copilotModel ?? 'gateway:anthropic/claude-sonnet-4.5'
  }
  const resolved = await resolveEffectiveWorkspaceAi({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    configuredAutonomyMode,
    configuredModels
  })

  if (!agentRow && !resolved.managed.enabled) return null

  return {
    resolved,
    workspaceAiConfig: resolved.workspaceAiConfig,
    agent: {
      autonomyMode: resolved.effectiveAutonomyMode,
      routerModel: resolved.managed.effectiveModels.router,
      agentModel: resolved.managed.effectiveModels.supportAgent,
      copilotModel: resolved.managed.effectiveModels.copilot,
      confidenceThreshold: agentRow?.confidenceThreshold ?? 0.75,
      systemPrompt: agentRow?.systemPrompt ?? '',
      piiRedactionEnabled: agentRow?.piiRedactionEnabled ?? true,
      topicRules: agentRow?.topicRulesJson ?? {}
    } satisfies AiAgentRuntimeConfig
  }
}

async function loadConversationMessages({
  dbClients,
  workspaceId,
  conversationId,
  includeInternal = true
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string
  includeInternal?: boolean
}): Promise<AiConversationMessage[]> {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId),
          ...(includeInternal ? [] : [eq(timelineEvents.visibility, 'public')])
        )
      )
      .orderBy(desc(timelineEvents.seqNum))
      .limit(40)
  )

  return rows.reverse().map((row) => {
    const rawBody = row.bodyMarkdown ?? ''
    const attachmentSummary =
      !rawBody.trim() && Array.isArray(row.attachmentsJson) && row.attachmentsJson.length > 0
        ? row.attachmentsJson
            .map((att) =>
              att.mimeType.startsWith('audio/')
                ? `[Voice message: ${att.filename}]`
                : `[Attachment: ${att.filename} (${att.mimeType})]`
            )
            .join(' ')
        : ''
    return {
      actorType:
        row.actorType === 'contact'
          ? 'contact'
          : row.actorType === 'agent'
            ? 'user'
            : row.actorType === 'ai_agent'
              ? 'ai_agent'
              : 'system',
      visibility: row.visibility as 'public' | 'internal',
      eventType: row.eventType,
      contentMarkdown: rawBody || attachmentSummary,
      createdAt: row.createdAt.toISOString()
    }
  })
}

async function recordUsage({
  dbClients,
  workspaceId,
  conversationId,
  timelineEventId,
  usage
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string | null
  timelineEventId?: string | null | undefined
  usage: AiUsageDto[]
}): Promise<void> {
  if (usage.length === 0) return
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx.insert(aiUsageLedger).values(
      usage.map((item) => ({
        id: generateUuidV7(),
        workspaceId,
        conversationId,
        timelineEventId: timelineEventId ?? null,
        provider: item.provider,
        model: item.model,
        tier: item.tier,
        inputTokens: item.inputTokens,
        outputTokens: item.outputTokens,
        cachedTokens: item.cachedTokens,
        estimatedCostUsd: item.estimatedCostUsd,
        latencyMs: item.latencyMs,
        billingSource: item.billingSource ?? 'byok',
        fallbackUsed: Boolean(item.fallbackUsed),
        errorCode: item.errorCode ?? null,
        createdAt: new Date()
      }))
    )
  )
}

function preview(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 140)
}

async function insertAiTimelineEvent({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId,
  actorType,
  actorName,
  eventType,
  visibility,
  bodyMarkdown,
  channelMeta,
  conversationStatus,
  updatePreview
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  workspaceId: string
  conversationId: string
  actorType: 'ai_agent' | 'system'
  actorName: string
  eventType: 'message' | 'internal_note' | 'ai_trace'
  visibility: 'public' | 'internal'
  bodyMarkdown: string
  channelMeta: Record<string, unknown>
  conversationStatus?: 'open' | 'pending_ai' | 'resolved' | undefined
  updatePreview?: boolean | undefined
}): Promise<{ event: typeof timelineEvents.$inferSelect }> {
  const eventId = generateUuidV7()
  const now = new Date()
  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType,
        actorId: null,
        actorName,
        eventType,
        visibility,
        bodyMarkdown,
        channelMetaJson: channelMeta,
        createdAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        ...(updatePreview ? { lastEventPreview: preview(bodyMarkdown) } : {}),
        ...(conversationStatus ? { status: conversationStatus } : {}),
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { event, summary }
  })

  if (!txResult.event) throw new Error('Could not insert AI timeline event')
  const eventDto = mapTimelineEventRow(txResult.event)
  await realtimeHub.publishTimelineEvent({ workspaceId, event: eventDto })
  if (txResult.summary)
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  return { event: txResult.event }
}

async function loadAvailableTools({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}): Promise<AvailableMcpTool[]> {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx.select().from(mcpServers).where(eq(mcpServers.workspaceId, workspaceId))
  )
  return rows.flatMap((server) =>
    Array.isArray(server.toolsCacheJson)
      ? server.toolsCacheJson.flatMap((tool) => {
          if (!tool || typeof tool !== 'object') return []
          const item = tool as { name?: unknown; description?: unknown; inputSchema?: unknown }
          if (typeof item.name !== 'string') return []
          if (policyForTool({ server, toolName: item.name }) === 'disabled') return []
          return [
            {
              serverId: toPublicId('mcpServer', server.id),
              serverName: server.name,
              name: item.name,
              description: typeof item.description === 'string' ? item.description : '',
              inputSchema:
                item.inputSchema && typeof item.inputSchema === 'object'
                  ? (item.inputSchema as Record<string, unknown>)
                  : {}
            }
          ]
        })
      : []
  )
}

function serverExposesTool(server: typeof mcpServers.$inferSelect, toolName: string): boolean {
  return Array.isArray(server.toolsCacheJson)
    ? server.toolsCacheJson.some(
        (tool) => tool && typeof tool === 'object' && (tool as { name?: unknown }).name === toolName
      )
    : false
}

function findToolServer({
  servers,
  call
}: {
  servers: Array<typeof mcpServers.$inferSelect>
  call: RequestedToolCall
}): typeof mcpServers.$inferSelect | null {
  const requestedServerUuid = call.serverId ? safeParsePublicId('mcpServer', call.serverId) : null
  if (call.serverId && !requestedServerUuid) return null
  if (requestedServerUuid) {
    return (
      servers.find(
        (server) =>
          server.id === requestedServerUuid &&
          server.healthStatus !== 'disabled' &&
          serverExposesTool(server, call.toolName)
      ) ?? null
    )
  }

  return (
    servers.find(
      (server) => server.healthStatus !== 'disabled' && serverExposesTool(server, call.toolName)
    ) ?? null
  )
}

async function handleRequestedToolCalls({
  dbClients,
  keyConfig,
  env,
  realtimeHub,
  workspaceId,
  conversationId,
  toolCalls
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: { SUBIZA_SSRF_ALLOWLIST: string }
  realtimeHub: RealtimeHub
  workspaceId: string
  conversationId: string
  toolCalls: RequestedToolCall[]
}) {
  const servers = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx.select().from(mcpServers).where(eq(mcpServers.workspaceId, workspaceId))
  )
  const traces = []

  for (const call of toolCalls) {
    const server = findToolServer({ servers, call })
    if (!server) {
      traces.push({
        serverId: null,
        serverName: 'unknown',
        toolName: call.toolName,
        arguments: call.arguments,
        policy: 'disabled' as const,
        status: 'failed' as const,
        approvalId: null,
        error: 'No MCP server exposes this tool'
      })
      continue
    }

    const policy = policyForTool({ server, toolName: call.toolName })
    const base = {
      serverId: toPublicId('mcpServer', server.id),
      serverName: server.name,
      toolName: call.toolName,
      arguments: call.arguments,
      policy,
      approvalId: null
    }

    if (policy === 'disabled') {
      traces.push({ ...base, status: 'rejected_policy' as const, error: 'Tool is disabled' })
      continue
    }

    const validation = validateMcpToolArguments({
      toolName: call.toolName,
      args: call.arguments,
      guardrails: server.argGuardrailsJson as Record<
        string,
        Record<string, McpGuardrailRule> | undefined
      >
    })
    if (!validation.ok) {
      traces.push({ ...base, status: 'failed' as const, error: validation.error })
      continue
    }

    if (policy === 'require_approval') {
      const { approval } = await createMcpApprovalRequest({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId,
        server,
        toolName: call.toolName,
        args: validation.arguments
      })
      traces.push({
        ...base,
        status: 'approval_required' as const,
        approvalId: toPublicId('mcpApproval', approval.id)
      })
      continue
    }

    const execution = await executeMcpTool({
      keyConfig,
      env,
      workspaceId,
      server,
      toolName: call.toolName,
      args: validation.arguments
    })
    traces.push(
      execution.ok
        ? {
            ...base,
            arguments: execution.arguments,
            status: 'executed' as const,
            result: execution.result,
            latencyMs: execution.latencyMs
          }
        : { ...base, status: 'failed' as const, error: execution.error }
    )
  }

  return traces
}

async function continuationContext({
  dbClients,
  workspaceId,
  continuationApprovalId
}: {
  dbClients: DbClients
  workspaceId: string
  continuationApprovalId?: string | undefined
}): Promise<string | undefined> {
  if (!continuationApprovalId) return undefined
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [approval] = await tx
      .select()
      .from(mcpToolApprovals)
      .where(
        and(
          eq(mcpToolApprovals.workspaceId, workspaceId),
          eq(mcpToolApprovals.id, continuationApprovalId)
        )
      )
      .limit(1)
    return approval ?? null
  })
  if (!row) return undefined
  return JSON.stringify(
    {
      toolName: row.toolName,
      status: row.status,
      arguments: row.approvedArgumentsJson ?? row.argumentsJson,
      result: row.resultJson,
      error: row.error
    },
    null,
    2
  )
}

async function dispatchAiEmailIfNeeded({
  dbClients,
  keyConfig,
  storageDriver,
  workspaceId,
  conversationId,
  eventId,
  bodyMarkdown
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  storageDriver: StorageDriver | undefined
  workspaceId: string
  conversationId: string
  eventId: string
  bodyMarkdown: string
}): Promise<void> {
  if (!storageDriver) return
  const context = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({
        channel: conversations.channel,
        subject: conversations.subject,
        contactEmail: contacts.primaryEmail,
        contactName: contacts.name
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    return row ?? null
  })
  if (context?.channel !== 'email') return

  const delivery = await dispatchOutboundEmailReply({
    dbClients,
    keyConfig,
    storageDriver,
    workspaceId,
    conversationId,
    contactEmail: context.contactEmail,
    contactName: context.contactName,
    agentName: 'Subiza AI',
    subject: context.subject ?? 'Support Reply',
    bodyMarkdown,
    attachmentRows: []
  })

  const meta = delivery.sent
    ? {
        status: 'sent',
        messageId: delivery.messageId,
        providerMessageId: delivery.providerMessageId
      }
    : { status: 'skipped', error: delivery.error }
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [event] = await tx
      .select({ channelMetaJson: timelineEvents.channelMetaJson })
      .from(timelineEvents)
      .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventId)))
      .limit(1)
    await tx
      .update(timelineEvents)
      .set({ channelMetaJson: { ...(event?.channelMetaJson ?? {}), emailDelivery: meta } })
      .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventId)))
  })
}

export async function processAiTurn({
  dbClients,
  realtimeHub,
  keyConfig,
  env,
  storageDriver,
  workspaceId,
  conversationId,
  continuationApprovalId,
  force = false
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  keyConfig: KeyRingConfig
  env: Pick<
    AppEnv,
    | 'SUBIZA_SSRF_ALLOWLIST'
    | 'SUBIZA_ENCRYPTION_KEY'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'AI_GATEWAY_API_KEY'
  >
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  conversationId: string
  continuationApprovalId?: string | undefined
  force?: boolean | undefined
}): Promise<{ status: 'skipped' | 'replied' | 'escalated' | 'awaiting_approval' }> {
  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (!runtime) return { status: 'skipped' }
  if (runtime.resolved.blockedReason) return { status: 'skipped' }
  if (!force && runtime.agent.autonomyMode !== 'autonomous') return { status: 'skipped' }

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: false
  })
  if (messages.length === 0) return { status: 'skipped' }

  const result = await runSupportTurn({
    agent: runtime.agent,
    messages,
    mode: 'autonomous',
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides,
    retrieveKnowledge: async (query) =>
      searchKnowledgeBase({
        dbClients,
        keyConfig,
        env,
        workspaceId,
        input: { query, limit: 8, includePrivate: false }
      }),
    handleToolCalls: async (toolCalls) =>
      handleRequestedToolCalls({
        dbClients,
        keyConfig,
        env,
        realtimeHub,
        workspaceId,
        conversationId,
        toolCalls
      }),
    additionalContext: await continuationContext({
      dbClients,
      workspaceId,
      continuationApprovalId
    }),
    allowToolCalls: !continuationApprovalId,
    availableTools: await loadAvailableTools({ dbClients, workspaceId })
  })

  const { event: traceEvent } = await insertAiTimelineEvent({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId,
    actorType: 'system',
    actorName: 'Subiza AI',
    eventType: 'ai_trace',
    visibility: 'internal',
    bodyMarkdown: 'AI execution trace',
    channelMeta: { trace: result.trace satisfies AiTrace },
    conversationStatus: result.toolTraces.some((trace) => trace.status === 'approval_required')
      ? 'pending_ai'
      : undefined
  })
  await recordUsage({
    dbClients,
    workspaceId,
    conversationId,
    timelineEventId: traceEvent.id,
    usage: result.usage
  })

  if (result.toolTraces.some((trace) => trace.status === 'approval_required'))
    return { status: 'awaiting_approval' }

  if (result.output.escalate) {
    const summary = result.output.internalSummary.map((item) => `- ${item}`).join('\n')
    await insertAiTimelineEvent({
      dbClients,
      realtimeHub,
      workspaceId,
      conversationId,
      actorType: 'ai_agent',
      actorName: 'Subiza AI',
      eventType: 'internal_note',
      visibility: 'internal',
      bodyMarkdown: `**AI handoff summary**\n${summary}\n\n**Escalation reason:** ${result.output.escalationReason ?? 'Human review required'}`,
      channelMeta: {
        confidence: result.output.confidence,
        sentiment: result.output.sentiment,
        aiEscalated: true
      },
      conversationStatus: 'open'
    })
    return { status: 'escalated' }
  }

  if (!result.output.replyMarkdown) return { status: 'skipped' }

  const { event } = await insertAiTimelineEvent({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId,
    actorType: 'ai_agent',
    actorName: 'Subiza AI',
    eventType: 'message',
    visibility: 'public',
    bodyMarkdown: result.output.replyMarkdown,
    channelMeta: {
      citations: result.output.citations,
      confidence: result.output.confidence,
      sentiment: result.output.sentiment
    },
    conversationStatus: 'open',
    updatePreview: true
  })

  await dispatchAiEmailIfNeeded({
    dbClients,
    keyConfig,
    storageDriver,
    workspaceId,
    conversationId,
    eventId: event.id,
    bodyMarkdown: result.output.replyMarkdown
  })

  return { status: 'replied' }
}

export async function createCopilotDraft({
  dbClients,
  realtimeHub,
  keyConfig,
  env,
  workspaceId,
  conversationId,
  userId,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  keyConfig: KeyRingConfig
  env: Pick<
    AppEnv,
    | 'SUBIZA_ENCRYPTION_KEY'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'AI_GATEWAY_API_KEY'
    | 'SUBIZA_SSRF_ALLOWLIST'
  >
  workspaceId: string
  conversationId: string
  userId: string
  input: CopilotDraftInput
}): Promise<AiServiceResult<{ draft: CopilotDraftOutput }, 403 | 404 | 422>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (!runtime) return { ok: false, statusCode: 422, error: 'AI agent is not configured' }
  if (runtime.resolved.blockedReason) {
    return { ok: false, statusCode: 422, error: runtime.resolved.blockedReason }
  }
  if (runtime.agent.autonomyMode === 'off') {
    return { ok: false, statusCode: 403, error: 'AI agent is disabled for this workspace' }
  }

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: true
  })
  if (messages.length === 0) return { ok: false, statusCode: 404, error: 'Conversation not found' }

  const result = await runCopilotDraft({
    agent: runtime.agent,
    messages,
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides,
    retrieveKnowledge: async (query) =>
      searchKnowledgeBase({
        dbClients,
        keyConfig,
        env,
        workspaceId,
        input: { query, limit: 8, includePrivate: true }
      }),
    instructions: input.instructions,
    includeCitations: input.includeCitations
  })

  const { event: traceEvent } = await insertAiTimelineEvent({
    dbClients,
    realtimeHub,
    workspaceId,
    conversationId,
    actorType: 'system',
    actorName: 'Subiza AI',
    eventType: 'ai_trace',
    visibility: 'internal',
    bodyMarkdown: 'Copilot draft trace',
    channelMeta: { trace: result.trace satisfies AiTrace, copilotDraft: result.output }
  })
  await recordUsage({
    dbClients,
    workspaceId,
    conversationId,
    timelineEventId: traceEvent.id,
    usage: result.usage
  })

  return { ok: true, data: { draft: result.output } }
}

export async function queueAiTurn({
  jobQueue,
  workspaceId,
  conversationId,
  continuationApprovalId
}: {
  jobQueue: JobQueue | null
  workspaceId: string
  conversationId: string
  continuationApprovalId?: string | undefined
}): Promise<void> {
  await jobQueue?.send(
    'ai.turn.process',
    {
      workspaceId,
      conversationId,
      ...(continuationApprovalId ? { continuationApprovalId } : {})
    },
    { singletonKey: `ai-turn:${conversationId}` }
  )
}
