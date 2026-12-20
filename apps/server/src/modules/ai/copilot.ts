import {
  runCopilotChatTurn,
  runEditorAssist,
  runTranslateText,
  runTriageSuggestions
} from '@subiza/ai'
import type { KeyRingConfig } from '@subiza/auth'
import {
  and,
  asc,
  conversations,
  copilotMessages,
  copilotThreads,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  withWorkspace,
  workspaceLabels
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiTriageOutput,
  type CopilotMessageDto,
  type CopilotStepDto,
  type CopilotThreadDto,
  type CreateCopilotThreadInput,
  type EditorAssistInput,
  type EditorAssistOutput,
  generateUuidV7,
  type SendCopilotMessageInput,
  safeParsePublicId,
  type TranslateInput,
  type TranslateOutput,
  toPublicId
} from '@subiza/shared'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { mapTimelineEventRow } from '../conversations/service'
import { searchKnowledgeBase } from '../knowledge/service'
import { canViewConversation, resolveMemberPermissions } from '../workspaces/permissions'
import { requireWorkspaceAccess } from '../workspaces/service'
import { type AiServiceResult, loadConversationMessages, loadRuntime, recordUsage } from './service'

function mapCopilotThread(row: typeof copilotThreads.$inferSelect): CopilotThreadDto {
  return {
    id: toPublicId('copilotThread', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    conversationId: row.conversationId ? toPublicId('conversation', row.conversationId) : null,
    userId: toPublicId('user', row.userId),
    aiAgentId: row.aiAgentId ? toPublicId('aiAgent', row.aiAgentId) : null,
    title: row.title ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapCopilotMessage(row: typeof copilotMessages.$inferSelect): CopilotMessageDto {
  return {
    id: toPublicId('copilotMessage', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    threadId: toPublicId('copilotThread', row.threadId),
    role: row.role as 'user' | 'assistant',
    contentMarkdown: row.contentMarkdown,
    steps: (Array.isArray(row.stepsJson) ? row.stepsJson : []) as CopilotStepDto[],
    citations: (Array.isArray(row.citationsJson)
      ? row.citationsJson
      : []) as CopilotMessageDto['citations'],
    suggestedReplyMarkdown: row.suggestedReplyMarkdown ?? null,
    createdAt: row.createdAt.toISOString()
  }
}

export async function listCopilotThreads({
  dbClients,
  workspaceId,
  userId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  conversationId?: string | undefined
}): Promise<AiServiceResult<{ threads: CopilotThreadDto[] }, 403>> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Agent role required' }

  const normalizedConvId = conversationId
    ? (safeParsePublicId('conversation', conversationId) ?? conversationId)
    : undefined

  if (normalizedConvId) {
    const [conv] = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
      tx
        .select({
          assigneeId: conversations.assigneeId,
          teamId: conversations.teamId,
          channel: conversations.channel
        })
        .from(conversations)
        .where(
          and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, normalizedConvId))
        )
        .limit(1)
    )
    if (conv && !canViewConversation(perms, conv)) {
      return { ok: false, statusCode: 403, error: 'Conversation access denied' }
    }
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(copilotThreads)
      .where(
        and(
          eq(copilotThreads.workspaceId, workspaceId),
          eq(copilotThreads.userId, userId),
          ...(normalizedConvId ? [eq(copilotThreads.conversationId, normalizedConvId)] : [])
        )
      )
      .orderBy(desc(copilotThreads.updatedAt))
      .limit(40)
  )

  return { ok: true, data: { threads: rows.map(mapCopilotThread) } }
}

export async function createCopilotThread({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: CreateCopilotThreadInput
}): Promise<AiServiceResult<{ thread: CopilotThreadDto }, 403>> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Agent role required' }

  const convId = input.conversationId
    ? (safeParsePublicId('conversation', input.conversationId) ?? input.conversationId)
    : null
  if (convId) {
    const [conv] = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
      tx
        .select({
          assigneeId: conversations.assigneeId,
          teamId: conversations.teamId,
          channel: conversations.channel
        })
        .from(conversations)
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, convId)))
        .limit(1)
    )
    if (conv && !canViewConversation(perms, conv)) {
      return { ok: false, statusCode: 403, error: 'Conversation access denied' }
    }
  }
  const agentId = input.aiAgentId
    ? (safeParsePublicId('aiAgent', input.aiAgentId) ?? input.aiAgentId)
    : null
  const now = new Date()

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(copilotThreads)
      .values({
        id: generateUuidV7(),
        workspaceId,
        conversationId: convId,
        userId,
        aiAgentId: agentId,
        title: input.title ?? null,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created ?? null
  })

  if (!row) {
    return { ok: false, statusCode: 403, error: 'Could not create Copilot thread' }
  }
  return { ok: true, data: { thread: mapCopilotThread(row) } }
}

export async function listCopilotMessages({
  dbClients,
  workspaceId,
  threadId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  threadId: string
  userId: string
}): Promise<AiServiceResult<{ messages: CopilotMessageDto[] }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [thread] = await tx
      .select()
      .from(copilotThreads)
      .where(and(eq(copilotThreads.workspaceId, workspaceId), eq(copilotThreads.id, threadId)))
      .limit(1)
    if (!thread) return null
    const msgs = await tx
      .select()
      .from(copilotMessages)
      .where(
        and(eq(copilotMessages.workspaceId, workspaceId), eq(copilotMessages.threadId, threadId))
      )
      .orderBy(asc(copilotMessages.createdAt))
    return msgs
  })

  return result
    ? { ok: true, data: { messages: result.map(mapCopilotMessage) } }
    : { ok: false, statusCode: 404, error: 'Copilot thread not found' }
}

export async function sendCopilotMessage({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  threadId,
  userId,
  input
}: {
  dbClients: DbClients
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
  threadId: string
  userId: string
  input: SendCopilotMessageInput
}): Promise<
  AiServiceResult<
    { userMessage: CopilotMessageDto; assistantMessage: CopilotMessageDto },
    403 | 404 | 422
  >
> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [thread] = await tx
      .select()
      .from(copilotThreads)
      .where(and(eq(copilotThreads.workspaceId, workspaceId), eq(copilotThreads.id, threadId)))
      .limit(1)
    if (!thread) return null
    const history = await tx
      .select()
      .from(copilotMessages)
      .where(
        and(eq(copilotMessages.workspaceId, workspaceId), eq(copilotMessages.threadId, threadId))
      )
      .orderBy(asc(copilotMessages.createdAt))
      .limit(30)
    return { thread, history }
  })

  if (!loaded) return { ok: false, statusCode: 404, error: 'Copilot thread not found' }

  const runtime = await loadRuntime({
    dbClients,
    keyConfig,
    env,
    workspaceId,
    aiAgentId: loaded.thread.aiAgentId ?? undefined
  })
  if (!runtime) return { ok: false, statusCode: 422, error: 'AI agent is not configured' }
  if (runtime.resolved.blockedReason) {
    return { ok: false, statusCode: 422, error: runtime.resolved.blockedReason }
  }
  if (runtime.agent.autonomyMode === 'off') {
    return { ok: false, statusCode: 403, error: 'AI agent is disabled for this workspace' }
  }

  const conversationMessages = loaded.thread.conversationId
    ? await loadConversationMessages({
        dbClients,
        workspaceId,
        conversationId: loaded.thread.conversationId,
        includeInternal: true
      })
    : []

  const userMsgRow = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [inserted] = await tx
      .insert(copilotMessages)
      .values({
        id: generateUuidV7(),
        workspaceId,
        threadId,
        role: 'user',
        contentMarkdown: input.contentMarkdown,
        stepsJson: [],
        citationsJson: [],
        suggestedReplyMarkdown: null,
        createdAt: new Date()
      })
      .returning()
    if (!inserted) throw new Error('Failed to insert copilot message')
    return inserted
  })

  const turn = await runCopilotChatTurn({
    agent: runtime.agent,
    conversationMessages,
    threadHistory: loaded.history.map((m) => ({
      role: m.role as 'user' | 'assistant',
      contentMarkdown: m.contentMarkdown,
      createdAt: m.createdAt.toISOString()
    })),
    userMessage: input.contentMarkdown,
    includeCitations: input.includeCitations,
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
      })
  })

  const assistantMsgRow = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    const [inserted] = await tx
      .insert(copilotMessages)
      .values({
        id: generateUuidV7(),
        workspaceId,
        threadId,
        role: 'assistant',
        contentMarkdown: turn.contentMarkdown,
        stepsJson: turn.steps,
        citationsJson: turn.citations,
        suggestedReplyMarkdown: turn.suggestedReplyMarkdown,
        createdAt: now
      })
      .returning()
    await tx
      .update(copilotThreads)
      .set({
        ...(loaded.thread.title ? {} : { title: input.contentMarkdown.slice(0, 80) }),
        updatedAt: now
      })
      .where(and(eq(copilotThreads.workspaceId, workspaceId), eq(copilotThreads.id, threadId)))
    if (!inserted) throw new Error('Failed to insert copilot message')
    return inserted
  })

  await recordUsage({
    dbClients,
    workspaceId,
    conversationId: loaded.thread.conversationId,
    usage: turn.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  return {
    ok: true,
    data: {
      userMessage: mapCopilotMessage(userMsgRow),
      assistantMessage: mapCopilotMessage(assistantMsgRow)
    }
  }
}

export async function assistEditor({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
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
  userId: string
  input: EditorAssistInput
}): Promise<AiServiceResult<EditorAssistOutput, 403 | 422>> {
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

  const conversationId = input.conversationId
    ? (safeParsePublicId('conversation', input.conversationId) ?? input.conversationId)
    : undefined

  const conversationMessages =
    input.action === 'summarize_thread' && conversationId
      ? await loadConversationMessages({
          dbClients,
          workspaceId,
          conversationId,
          includeInternal: true
        })
      : []

  if (input.action !== 'summarize_thread' && !input.text.trim()) {
    return { ok: false, statusCode: 422, error: 'Provide text for the editor assistant' }
  }

  const res = await runEditorAssist({
    agent: runtime.agent,
    action: input.action,
    text: input.text,
    conversationMessages,
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides
  })

  await recordUsage({
    dbClients,
    workspaceId,
    conversationId: conversationId ?? null,
    usage: res.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  return { ok: true, data: { resultMarkdown: res.resultMarkdown } }
}

export async function translateMessageOrText({
  dbClients,
  realtimeHub,
  keyConfig,
  env,
  workspaceId,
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
  userId: string
  input: TranslateInput
}): Promise<AiServiceResult<TranslateOutput, 403 | 404 | 422>> {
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

  const eventId = input.timelineEventId
    ? (safeParsePublicId('event', input.timelineEventId) ?? input.timelineEventId)
    : undefined

  let sourceText = input.text ?? ''
  let eventRow: typeof timelineEvents.$inferSelect | null = null
  if (eventId) {
    eventRow = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [row] = await tx
        .select()
        .from(timelineEvents)
        .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventId)))
        .limit(1)
      return row ?? null
    })
    if (!eventRow) return { ok: false, statusCode: 404, error: 'Timeline event not found' }
    const cached = eventRow.translationsJson?.[input.targetLocale]
    if (cached) {
      return {
        ok: true,
        data: {
          translatedText: cached,
          detectedSourceLocale: 'cached',
          targetLocale: input.targetLocale
        }
      }
    }
    sourceText = eventRow.bodyMarkdown
  }

  if (!sourceText.trim()) {
    return { ok: false, statusCode: 422, error: 'Nothing to translate' }
  }

  const result = await runTranslateText({
    agent: runtime.agent,
    text: sourceText,
    targetLocale: input.targetLocale,
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides
  })

  if (eventRow) {
    const nextTranslations = {
      ...(eventRow.translationsJson ?? {}),
      [input.targetLocale]: result.translatedText
    }
    const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      tx
        .update(timelineEvents)
        .set({ translationsJson: nextTranslations })
        .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventRow.id)))
        .returning()
    )
    if (updated) {
      await realtimeHub.publishTimelineEvent({
        workspaceId,
        event: mapTimelineEventRow(updated)
      })
    }
  }

  await recordUsage({
    dbClients,
    workspaceId,
    conversationId: eventRow?.conversationId ?? null,
    usage: result.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  return {
    ok: true,
    data: {
      translatedText: result.translatedText,
      detectedSourceLocale: result.detectedSourceLocale,
      targetLocale: result.targetLocale
    }
  }
}

export async function suggestConversationTriage({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  conversationId,
  userId
}: {
  dbClients: DbClients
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
}): Promise<AiServiceResult<{ suggestion: AiTriageOutput }, 403 | 404 | 422>> {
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

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: true
  })
  if (messages.length === 0) return { ok: false, statusCode: 404, error: 'Conversation not found' }

  const labels = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({
        slug: workspaceLabels.slug,
        title: workspaceLabels.title,
        description: workspaceLabels.description
      })
      .from(workspaceLabels)
      .where(eq(workspaceLabels.workspaceId, workspaceId))
  )

  const res = await runTriageSuggestions({
    agent: runtime.agent,
    messages,
    availableLabels: labels,
    workspaceAiConfig: runtime.workspaceAiConfig,
    pricingOverrides: runtime.resolved.pricingOverrides,
    billingSource: runtime.resolved.billingSource,
    ssrfAllowlist: env.SUBIZA_SSRF_ALLOWLIST,
    attribution: { workspaceId, planTier: runtime.resolved.planTier },
    slotOverrides: runtime.resolved.slotOverrides
  })

  await recordUsage({
    dbClients,
    workspaceId,
    conversationId,
    usage: res.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  return {
    ok: true,
    data: {
      suggestion: {
        priority: res.priority,
        labels: res.labels,
        rationale: res.rationale
      }
    }
  }
}
