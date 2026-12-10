import type { KeyRingConfig } from '@subiza/auth'
import {
  aiAgentChannelBindings,
  aiAgents,
  and,
  asc,
  conversations,
  type DbClients,
  eq,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiAgentDto,
  type ConversationSummaryDto,
  generateUuidV7,
  safeParsePublicId,
  toPublicId,
  type UpsertAiAgentBindingsInput,
  type UpsertAiAgentInput
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'
import { resolveEffectiveWorkspaceAi } from './managed-runtime'
import { type AiServiceResult, mapAgent, mapBinding, queueAiTurn } from './service'

export async function listAiAgents({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<AiServiceResult<{ agents: AiAgentDto[] }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [agentRows, bindingRows] = await Promise.all([
      tx
        .select()
        .from(aiAgents)
        .where(eq(aiAgents.workspaceId, workspaceId))
        .orderBy(asc(aiAgents.createdAt)),
      tx
        .select()
        .from(aiAgentChannelBindings)
        .where(eq(aiAgentChannelBindings.workspaceId, workspaceId))
        .orderBy(asc(aiAgentChannelBindings.createdAt))
    ])
    return { agentRows, bindingRows }
  })

  const bindingsByAgent = new Map<string, ReturnType<typeof mapBinding>[]>()
  for (const b of rows.bindingRows) {
    const list = bindingsByAgent.get(b.aiAgentId) ?? []
    list.push(mapBinding(b))
    bindingsByAgent.set(b.aiAgentId, list)
  }

  return {
    ok: true,
    data: {
      agents: rows.agentRows.map((a) => mapAgent(a, bindingsByAgent.get(a.id) ?? []))
    }
  }
}

export async function createAiAgent({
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

  const isManagedLocked = resolved.managed.enabled && !resolved.managed.allowByokOverride
  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [inserted] = await tx
      .insert(aiAgents)
      .values({
        id: generateUuidV7(),
        workspaceId,
        name: input.name,
        autonomyMode: input.autonomyMode,
        routerModel: isManagedLocked ? resolved.managed.effectiveModels.router : input.routerModel,
        agentModel: isManagedLocked
          ? resolved.managed.effectiveModels.supportAgent
          : input.agentModel,
        copilotModel: isManagedLocked
          ? resolved.managed.effectiveModels.copilot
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
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return inserted ?? null
  })

  return row
    ? { ok: true, data: { agent: mapAgent(row, []) } }
    : { ok: false, statusCode: 400, error: 'Could not create AI agent' }
}

export async function updateAiAgentById({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  agentId,
  userId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceId: string
  agentId: string
  userId: string
  input: UpsertAiAgentInput
}): Promise<AiServiceResult<{ agent: AiAgentDto }, 403 | 404>> {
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

  const isManagedLocked = resolved.managed.enabled && !resolved.managed.allowByokOverride
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
      .limit(1)
    if (!existing) return null

    const [updated] = await tx
      .update(aiAgents)
      .set({
        name: input.name,
        autonomyMode: input.autonomyMode,
        routerModel: isManagedLocked ? existing.routerModel : input.routerModel,
        agentModel: isManagedLocked ? existing.agentModel : input.agentModel,
        copilotModel: isManagedLocked ? existing.copilotModel : input.copilotModel,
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
      })
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
      .returning()
    const bindings = await tx
      .select()
      .from(aiAgentChannelBindings)
      .where(
        and(
          eq(aiAgentChannelBindings.workspaceId, workspaceId),
          eq(aiAgentChannelBindings.aiAgentId, agentId)
        )
      )
    return updated ? mapAgent(updated, bindings.map(mapBinding)) : null
  })

  return result
    ? { ok: true, data: { agent: result } }
    : { ok: false, statusCode: 404, error: 'AI agent not found' }
}

export async function deleteAiAgentById({
  dbClients,
  workspaceId,
  agentId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  agentId: string
  userId: string
}): Promise<AiServiceResult<{ ok: true }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .delete(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
      .returning({ id: aiAgents.id })
    return row ?? null
  })

  return deleted
    ? { ok: true, data: { ok: true } }
    : { ok: false, statusCode: 404, error: 'AI agent not found' }
}

export async function replaceAiAgentBindings({
  dbClients,
  workspaceId,
  agentId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  agentId: string
  userId: string
  input: UpsertAiAgentBindingsInput
}): Promise<AiServiceResult<{ bindings: ReturnType<typeof mapBinding>[] }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [agent] = await tx
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, agentId)))
      .limit(1)
    if (!agent) return null

    await tx
      .delete(aiAgentChannelBindings)
      .where(
        and(
          eq(aiAgentChannelBindings.workspaceId, workspaceId),
          eq(aiAgentChannelBindings.aiAgentId, agentId)
        )
      )

    if (input.bindings.length === 0) return []
    const now = new Date()
    const inserted = await tx
      .insert(aiAgentChannelBindings)
      .values(
        input.bindings.map((b) => ({
          id: generateUuidV7(),
          workspaceId,
          aiAgentId: agentId,
          channelConnectionId: b.channelConnectionId
            ? (safeParsePublicId('channelConnection', b.channelConnectionId) ??
              b.channelConnectionId)
            : null,
          channelType: b.channelType ?? null,
          audienceRulesJson: b.audienceRules,
          scheduleJson: b.schedule,
          priority: b.priority,
          createdAt: now,
          updatedAt: now
        }))
      )
      .returning()
    return inserted.map(mapBinding)
  })

  return result
    ? { ok: true, data: { bindings: result } }
    : { ok: false, statusCode: 404, error: 'AI agent not found' }
}

export async function assignConversationToAiAgent({
  dbClients,
  realtimeHub,
  jobQueue,
  workspaceId,
  conversationId,
  userId,
  userName,
  aiAgentId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  jobQueue: JobQueue | null
  workspaceId: string
  conversationId: string
  userId: string
  userName: string
  aiAgentId?: string | undefined
}): Promise<AiServiceResult<{ conversation: ConversationSummaryDto }, 403 | 404 | 422>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const parsedAgentId = aiAgentId
    ? (safeParsePublicId('aiAgent', aiAgentId) ?? aiAgentId)
    : undefined

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [agent] = parsedAgentId
      ? await tx
          .select()
          .from(aiAgents)
          .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, parsedAgentId)))
          .limit(1)
      : await tx
          .select()
          .from(aiAgents)
          .where(eq(aiAgents.workspaceId, workspaceId))
          .orderBy(asc(aiAgents.createdAt))
          .limit(1)
    if (!agent) return { kind: 'no_agent' as const }

    const [conv] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv) return null

    const now = new Date()
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const [evt] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'agent',
        actorId: userId,
        actorName: userName,
        eventType: 'assignment',
        visibility: 'internal',
        bodyMarkdown: `Assigned conversation to AI assistant **${agent.name}**.`,
        channelMetaJson: { aiAgentId: toPublicId('aiAgent', agent.id), aiAgentName: agent.name },
        createdAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        status: 'pending_ai',
        assigneeId: null,
        resolvedAt: null,
        lastEventId: evt?.id ?? conv.lastEventId,
        lastEventAt: now,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return summary ? { summary, agentId: agent.id } : null
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Conversation not found' }
  if ('kind' in txResult) return { ok: false, statusCode: 422, error: 'No AI assistant configured' }

  await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  await queueAiTurn({
    jobQueue,
    dbClients,
    workspaceId,
    conversationId,
    aiAgentId: txResult.agentId,
    immediate: true
  })

  return { ok: true, data: { conversation: txResult.summary } }
}
