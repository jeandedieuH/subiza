import {
  type AiAgentRuntimeConfig,
  type AiConversationMessage,
  type AvailableMcpTool,
  buildBurstCoalesceOptions,
  runCopilotDraft,
  runSupportTurn,
  validateMcpToolArguments
} from '@subiza/ai'
import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  aiAgentChannelBindings,
  aiAgents,
  aiUsageLedger,
  and,
  asc,
  contactNotes,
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
  type AiAgentChannelBindingDto,
  type AiAgentDto,
  type AiTrace,
  type AiUsageDto,
  type AiUsageLedgerEntryDto,
  type ConversationChannel,
  type CopilotDraftInput,
  type CopilotDraftOutput,
  creditsForEstimatedCostUsd,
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
import { recordManagedAiCreditUsage, resolveEffectiveWorkspaceAi } from './managed-runtime'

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

export function mapBinding(
  row: typeof aiAgentChannelBindings.$inferSelect
): AiAgentChannelBindingDto {
  return {
    id: toPublicId('aiAgentBinding', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    aiAgentId: toPublicId('aiAgent', row.aiAgentId),
    channelConnectionId: row.channelConnectionId
      ? toPublicId('channelConnection', row.channelConnectionId)
      : null,
    channelType: (row.channelType as ConversationChannel | null) ?? null,
    audienceRules: row.audienceRulesJson ?? {},
    schedule: row.scheduleJson ?? {},
    priority: row.priority,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export function mapAgent(
  row: typeof aiAgents.$inferSelect,
  bindings?: AiAgentChannelBindingDto[]
): AiAgentDto {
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
    inactivityMode: (row.inactivityMode as AiAgentDto['inactivityMode']) ?? 'wait',
    inactivityMinutes: row.inactivityMinutes ?? 1440,
    closingMessageMarkdown: row.closingMessageMarkdown ?? null,
    burstDebounceMs: row.burstDebounceMs ?? 2500,
    memoryEnabled: row.memoryEnabled ?? false,
    faqMiningEnabled: row.faqMiningEnabled ?? false,
    includeCitations: row.includeCitations ?? true,
    ...(bindings ? { bindings } : {}),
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

export async function firstAgent({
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

export async function findAgentById({
  dbClients,
  workspaceId,
  agentId
}: {
  dbClients: DbClients
  workspaceId: string
  agentId: string
}): Promise<typeof aiAgents.$inferSelect | null> {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
      .limit(1)
    return row ?? null
  })
}

export type AiServiceResult<T, S extends number = 400 | 403 | 404 | 409 | 422> =
  { ok: true; data: T } | { ok: false; statusCode: S; error: string }

export async function getAiConfiguration({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'>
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
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'>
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
  if (resolved.planTier === 'free' && !resolved.isPlatformAdminExempt) {
    return {
      ok: false,
      statusCode: 403,
      error: 'AI is not included in the Free plan. Upgrade to Starter or higher.'
    }
  }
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
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'>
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
      inactivityMode: input.inactivityMode,
      inactivityMinutes: input.inactivityMinutes,
      closingMessageMarkdown: input.closingMessageMarkdown,
      burstDebounceMs: input.burstDebounceMs,
      memoryEnabled: input.memoryEnabled,
      faqMiningEnabled: input.faqMiningEnabled,
      includeCitations: input.includeCitations,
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

export async function loadRuntime({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  aiAgentId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceId: string
  aiAgentId?: string | undefined
}) {
  const agentRow = aiAgentId
    ? await findAgentById({ dbClients, workspaceId, agentId: aiAgentId })
    : await firstAgent({ dbClients, workspaceId })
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

  let fallbackAiName = 'Subiza AI'
  try {
    const [ws] = await dbClients.adminDb
      .select({
        name: workspaces.name,
        whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    if (ws?.whiteLabelHidePoweredBy) fallbackAiName = `${ws.name} AI`
  } catch {
    // Graceful fallback in unit-test fakeDb environments.
  }

  return {
    agentRow,
    resolved,
    workspaceAiConfig: resolved.workspaceAiConfig,
    agent: {
      id: agentRow?.id,
      name: agentRow?.name ?? fallbackAiName,
      autonomyMode: resolved.effectiveAutonomyMode,
      routerModel: resolved.managed.effectiveModels.router,
      agentModel: resolved.managed.effectiveModels.supportAgent,
      copilotModel: resolved.managed.effectiveModels.copilot,
      confidenceThreshold: agentRow?.confidenceThreshold ?? 0.75,
      systemPrompt: agentRow?.systemPrompt ?? '',
      piiRedactionEnabled: agentRow?.piiRedactionEnabled ?? true,
      topicRules: agentRow?.topicRulesJson ?? {},
      inactivityMode:
        (agentRow?.inactivityMode as AiAgentRuntimeConfig['inactivityMode']) ?? 'wait',
      inactivityMinutes: agentRow?.inactivityMinutes ?? 1440,
      closingMessageMarkdown: agentRow?.closingMessageMarkdown ?? null,
      burstDebounceMs: agentRow?.burstDebounceMs ?? 2500,
      memoryEnabled: agentRow?.memoryEnabled ?? false,
      faqMiningEnabled: agentRow?.faqMiningEnabled ?? false,
      includeCitations: agentRow?.includeCitations ?? true
    } satisfies AiAgentRuntimeConfig
  }
}

export async function loadConversationMessages({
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
    const transcript = row.transcriptText?.trim()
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
    const interactive = row.interactivePayloadJson as
      | { kind?: string; formId?: string; values?: Record<string, unknown> }
      | undefined
    const formSubmission =
      interactive?.kind === 'form_submission' && interactive.values
        ? `[Interactive form submission: ${interactive.formId ?? 'form'}]\n${Object.entries(
            interactive.values
          )
            .map(
              ([key, value]) =>
                `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
            )
            .join('\n')}`
        : ''
    const baseContent = [rawBody || attachmentSummary, formSubmission].filter(Boolean).join('\n')
    const contentMarkdown = transcript
      ? `${baseContent}${baseContent ? '\n' : ''}[Voice transcript]: ${transcript}`
      : baseContent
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
      contentMarkdown,
      createdAt: row.createdAt.toISOString()
    }
  })
}

export async function recordUsage({
  dbClients,
  workspaceId,
  conversationId,
  timelineEventId,
  usage,
  isPlatformAdminExempt = false
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string | null
  timelineEventId?: string | null | undefined
  usage: AiUsageDto[]
  isPlatformAdminExempt?: boolean | undefined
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

  const managedUsage = usage.filter((item) => item.billingSource === 'managed')
  const managedTokens = managedUsage.reduce(
    (acc, item) => acc + item.inputTokens + item.outputTokens,
    0
  )
  const managedCostUsd = managedUsage.reduce((acc, item) => acc + (item.estimatedCostUsd ?? 0), 0)
  if (managedTokens > 0 && !isPlatformAdminExempt) {
    // Credits represent estimated upstream provider cost, not token volume. A conservative
    // one-credit floor prevents free managed usage when a provider/model price is missing.
    const credits = Math.max(1, creditsForEstimatedCostUsd(managedCostUsd))
    await recordManagedAiCreditUsage({
      dbClients,
      workspaceId,
      credits,
      metadata: { conversationId, tokens: managedTokens, estimatedCostUsd: managedCostUsd }
    })
  }
}

function preview(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 140)
}

export async function insertAiTimelineEvent({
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
  aiHandoffReason,
  updatePreview
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  workspaceId: string
  conversationId: string
  actorType: 'ai_agent' | 'system'
  actorName: string
  eventType: 'message' | 'internal_note' | 'ai_trace' | 'status_change' | 'assignment'
  visibility: 'public' | 'internal'
  bodyMarkdown: string
  channelMeta: Record<string, unknown>
  conversationStatus?: 'open' | 'pending_ai' | 'resolved' | undefined
  aiHandoffReason?: string | null | undefined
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
        ...(conversationStatus === 'resolved' ? { resolvedAt: now } : {}),
        ...(aiHandoffReason !== undefined ? { aiHandoffReason } : {}),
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

function fallbackAiNameForEmail(context: {
  workspaceName?: string | null
  whiteLabelHidePoweredBy?: boolean | null
}): string {
  return context.whiteLabelHidePoweredBy && context.workspaceName
    ? `${context.workspaceName} AI`
    : 'Subiza AI'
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
        contactName: contacts.name,
        workspaceName: workspaces.name,
        whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(workspaces, eq(conversations.workspaceId, workspaces.id))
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
    agentName: fallbackAiNameForEmail(context),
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

function matchesAudienceRules(
  rules: Record<string, unknown>,
  contact: { locale: string; attributesJson: Record<string, unknown> } | null,
  conversationTags: string[]
): boolean {
  if (!rules || Object.keys(rules).length === 0) return true
  if (typeof rules.locale === 'string' && contact?.locale !== rules.locale) return false
  if (Array.isArray(rules.locales) && rules.locales.length > 0) {
    if (!contact || !rules.locales.includes(contact.locale)) return false
  }
  if (Array.isArray(rules.tags) && rules.tags.length > 0) {
    const tagSet = new Set(conversationTags)
    if (!rules.tags.some((t) => typeof t === 'string' && tagSet.has(t))) return false
  }
  if (rules.attributes && typeof rules.attributes === 'object' && contact) {
    for (const [k, v] of Object.entries(rules.attributes as Record<string, unknown>)) {
      if (contact.attributesJson[k] !== v) return false
    }
  }
  return true
}

function matchesScheduleRules(schedule: Record<string, unknown>, now = new Date()): boolean {
  if (!schedule || Object.keys(schedule).length === 0) return true
  const tz = typeof schedule.timezone === 'string' && schedule.timezone ? schedule.timezone : 'UTC'
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now)
    const weekday =
      parts
        .find((p) => p.type === 'weekday')
        ?.value.toLowerCase()
        .slice(0, 3) ?? 'mon'
    const hh = parts.find((p) => p.type === 'hour')?.value ?? '00'
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '00'
    const hhmm = `${hh}:${mm}`
    if (Array.isArray(schedule.days) && schedule.days.length > 0) {
      const normalizedDays = schedule.days.map((d) => String(d).toLowerCase().slice(0, 3))
      if (!normalizedDays.includes(weekday)) return false
    }
    if (typeof schedule.start === 'string' && hhmm < schedule.start) return false
    if (typeof schedule.end === 'string' && hhmm > schedule.end) return false
    return true
  } catch {
    return true
  }
}

export async function resolveMatchingAiAgentId({
  dbClients,
  workspaceId,
  channel,
  contact,
  tags
}: {
  dbClients: DbClients
  workspaceId: string
  channel: string
  contact: { locale: string; attributesJson: Record<string, unknown> } | null
  tags: string[]
}): Promise<string | undefined> {
  const bindings = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(aiAgentChannelBindings)
      .where(eq(aiAgentChannelBindings.workspaceId, workspaceId))
      .orderBy(desc(aiAgentChannelBindings.priority), asc(aiAgentChannelBindings.createdAt))
  )
  for (const binding of bindings) {
    if (binding.channelType && binding.channelType !== channel) continue
    if (!matchesAudienceRules(binding.audienceRulesJson ?? {}, contact, tags)) continue
    if (!matchesScheduleRules(binding.scheduleJson ?? {})) continue
    return binding.aiAgentId
  }
  return undefined
}

export async function processAiTurn({
  dbClients,
  realtimeHub,
  keyConfig,
  env,
  storageDriver,
  workspaceId,
  conversationId,
  aiAgentId,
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
    | 'ADMIN_ALLOWLIST_EMAILS'
  >
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  conversationId: string
  aiAgentId?: string | undefined
  continuationApprovalId?: string | undefined
  force?: boolean | undefined
}): Promise<{ status: 'skipped' | 'replied' | 'escalated' | 'awaiting_approval' }> {
  const convContext = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv) return null
    const [contact] = await tx
      .select({
        id: contacts.id,
        locale: contacts.locale,
        attributesJson: contacts.attributesJson
      })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, conv.contactId)))
      .limit(1)
    return { conv, contact: contact ?? null }
  })

  const matchedAgentId =
    aiAgentId ??
    (convContext
      ? await resolveMatchingAiAgentId({
          dbClients,
          workspaceId,
          channel: convContext.conv.channel,
          contact: convContext.contact,
          tags: convContext.conv.tagsText ?? []
        })
      : undefined)

  const runtime = await loadRuntime({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    aiAgentId: matchedAgentId
  })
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

  const contactId = convContext?.contact?.id
  const contactMemories =
    runtime.agent.memoryEnabled && contactId
      ? await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
          const notes = await tx
            .select({ bodyMarkdown: contactNotes.bodyMarkdown })
            .from(contactNotes)
            .where(
              and(
                eq(contactNotes.workspaceId, workspaceId),
                eq(contactNotes.contactId, contactId),
                eq(contactNotes.source, 'ai_memory')
              )
            )
            .orderBy(desc(contactNotes.createdAt))
            .limit(8)
          return notes.map((n) => n.bodyMarkdown)
        })
      : []

  const agentName = runtime.agent.name || 'Subiza AI'

  const result = await runSupportTurn({
    agent: runtime.agent,
    messages,
    mode: 'autonomous',
    channel: (convContext?.conv.channel as ConversationChannel | undefined) ?? undefined,
    contactMemories,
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
    actorName: agentName,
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
    usage: result.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  if (result.toolTraces.some((trace) => trace.status === 'approval_required'))
    return { status: 'awaiting_approval' }

  if (result.output.escalate) {
    const handoffReason = result.output.escalationReason ?? 'Human review required'
    const summary = result.output.internalSummary.map((item) => `- ${item}`).join('\n')
    await insertAiTimelineEvent({
      dbClients,
      realtimeHub,
      workspaceId,
      conversationId,
      actorType: 'ai_agent',
      actorName: agentName,
      eventType: 'internal_note',
      visibility: 'internal',
      bodyMarkdown: `**AI handoff summary**\n${summary}\n\n**Escalation reason:** ${handoffReason}`,
      channelMeta: {
        confidence: result.output.confidence,
        sentiment: result.output.sentiment,
        aiEscalated: true
      },
      conversationStatus: 'open',
      aiHandoffReason: handoffReason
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
    actorName: agentName,
    eventType: 'message',
    visibility: 'public',
    bodyMarkdown: result.output.replyMarkdown,
    channelMeta: {
      citations: runtime.agent.includeCitations === false ? [] : result.output.citations,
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
    | 'ADMIN_ALLOWLIST_EMAILS'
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
    actorName: runtime.agent.name || 'Subiza AI',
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
    usage: result.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  return { ok: true, data: { draft: result.output } }
}

export async function queueAiTurn({
  jobQueue,
  dbClients,
  workspaceId,
  conversationId,
  aiAgentId,
  continuationApprovalId,
  burstDebounceMs,
  immediate = false
}: {
  jobQueue: JobQueue | null
  dbClients?: DbClients | undefined
  workspaceId: string
  conversationId: string
  aiAgentId?: string | undefined
  continuationApprovalId?: string | undefined
  burstDebounceMs?: number | undefined
  immediate?: boolean | undefined
}): Promise<void> {
  if (!jobQueue) return
  let resolvedDebounce = burstDebounceMs
  if (resolvedDebounce === undefined && !immediate && dbClients) {
    const agent = aiAgentId
      ? await findAgentById({ dbClients, workspaceId, agentId: aiAgentId })
      : await firstAgent({ dbClients, workspaceId })
    resolvedDebounce = agent?.burstDebounceMs ?? 2500
  }
  const options = buildBurstCoalesceOptions({
    conversationId,
    burstDebounceMs: resolvedDebounce,
    immediate: immediate || Boolean(continuationApprovalId)
  })
  await jobQueue.send(
    'ai.turn.process',
    {
      workspaceId,
      conversationId,
      ...(aiAgentId ? { aiAgentId } : {}),
      ...(continuationApprovalId ? { continuationApprovalId } : {})
    },
    options
  )
}
