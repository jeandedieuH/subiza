import { runFaqSuggestionExtraction } from '@subiza/ai'
import type { KeyRingConfig } from '@subiza/auth'
import {
  aiKbSuggestions,
  and,
  conversations,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiKbSuggestionDto,
  type ApproveAiKbSuggestionInput,
  generateUuidV7,
  safeParsePublicId,
  toPublicId
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import { createKbArticle } from '../knowledge/service'
import { requireWorkspaceAccess } from '../workspaces/service'
import { type AiServiceResult, loadConversationMessages, loadRuntime, recordUsage } from './service'

function mapSuggestion(row: typeof aiKbSuggestions.$inferSelect): AiKbSuggestionDto {
  return {
    id: toPublicId('aiKbSuggestion', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    aiAgentId: row.aiAgentId ? toPublicId('aiAgent', row.aiAgentId) : null,
    sourceConversationId: row.sourceConversationId
      ? toPublicId('conversation', row.sourceConversationId)
      : null,
    question: row.question,
    proposedAnswerMarkdown: row.proposedAnswerMarkdown,
    status: row.status as AiKbSuggestionDto['status'],
    publishedArticleId: row.publishedArticleId
      ? toPublicId('article', row.publishedArticleId)
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listAiKbSuggestions({
  dbClients,
  workspaceId,
  userId,
  status
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  status?: 'pending' | 'approved' | 'dismissed' | undefined
}): Promise<AiServiceResult<{ suggestions: AiKbSuggestionDto[] }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(aiKbSuggestions)
      .where(
        and(
          eq(aiKbSuggestions.workspaceId, workspaceId),
          ...(status ? [eq(aiKbSuggestions.status, status)] : [])
        )
      )
      .orderBy(desc(aiKbSuggestions.createdAt))
      .limit(100)
  )

  return { ok: true, data: { suggestions: rows.map(mapSuggestion) } }
}

export async function mineFaqGapForConversation({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  conversationId,
  force = false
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
  force?: boolean | undefined
}): Promise<{ created: boolean }> {
  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (!runtime || runtime.resolved.blockedReason || runtime.agent.autonomyMode === 'off') {
    return { created: false }
  }
  if (!force && !runtime.agent.faqMiningEnabled) return { created: false }

  const existing = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [prior] = await tx
      .select({ id: aiKbSuggestions.id })
      .from(aiKbSuggestions)
      .where(
        and(
          eq(aiKbSuggestions.workspaceId, workspaceId),
          eq(aiKbSuggestions.sourceConversationId, conversationId)
        )
      )
      .limit(1)
    if (prior) return { skip: true as const }

    // Focus on threads that involved a human agent and did not already resolve via KB citations.
    const events = await tx
      .select({
        actorType: timelineEvents.actorType,
        channelMetaJson: timelineEvents.channelMetaJson
      })
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId)
        )
      )
    const hasHuman = events.some((e) => e.actorType === 'agent')
    const hadKbHit = events.some((e) => {
      const citations = (e.channelMetaJson as { citations?: unknown[] } | null)?.citations
      return Array.isArray(citations) && citations.length > 0
    })
    return { skip: !hasHuman || hadKbHit }
  })

  if (existing.skip) return { created: false }

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: false
  })
  if (messages.length < 2) return { created: false }

  const extracted = await runFaqSuggestionExtraction({
    agent: runtime.agent,
    messages,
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
    usage: extracted.usage,
    isPlatformAdminExempt: runtime.resolved.isPlatformAdminExempt
  })

  if (!extracted.hasGap || !extracted.question.trim() || !extracted.proposedAnswerMarkdown.trim()) {
    return { created: false }
  }

  const now = new Date()
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx.insert(aiKbSuggestions).values({
      id: generateUuidV7(),
      workspaceId,
      aiAgentId: runtime.agentRow?.id ?? null,
      sourceConversationId: conversationId,
      question: extracted.question.trim(),
      proposedAnswerMarkdown: extracted.proposedAnswerMarkdown.trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now
    })
  )

  return { created: true }
}

export async function mineFaqGapsForWorkspace({
  dbClients,
  keyConfig,
  env,
  workspaceId,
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
  userId: string
}): Promise<AiServiceResult<{ scanned: number; created: number }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const resolved = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, 'resolved')))
      .orderBy(desc(conversations.resolvedAt))
      .limit(20)
  )

  let created = 0
  for (const conv of resolved) {
    try {
      const res = await mineFaqGapForConversation({
        dbClients,
        keyConfig,
        env,
        workspaceId,
        conversationId: conv.id,
        force: true
      })
      if (res.created) created += 1
    } catch {
      // Continue scanning remaining resolved threads.
    }
  }

  return { ok: true, data: { scanned: resolved.length, created } }
}

export async function approveAiKbSuggestion({
  dbClients,
  jobQueue,
  workspaceId,
  suggestionId,
  userId,
  input
}: {
  dbClients: DbClients
  jobQueue: JobQueue | null
  workspaceId: string
  suggestionId: string
  userId: string
  input: ApproveAiKbSuggestionInput
}): Promise<AiServiceResult<{ suggestion: AiKbSuggestionDto }, 403 | 404 | 422>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const suggestion = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(aiKbSuggestions)
      .where(
        and(eq(aiKbSuggestions.workspaceId, workspaceId), eq(aiKbSuggestions.id, suggestionId))
      )
      .limit(1)
    return row ?? null
  })
  if (!suggestion) return { ok: false, statusCode: 404, error: 'Suggestion not found' }

  const collectionId = safeParsePublicId('collection', input.collectionId) ?? input.collectionId
  const created = await createKbArticle({
    dbClients,
    jobQueue,
    workspaceId,
    userId,
    input: {
      collectionId,
      title: input.title ?? suggestion.question,
      contentMarkdown: input.bodyMarkdown ?? suggestion.proposedAnswerMarkdown,
      status: input.publish ? 'published' : 'draft',
      locale: 'en',
      noindex: false
    }
  })

  if (!created.ok) {
    return { ok: false, statusCode: created.statusCode, error: created.error }
  }

  const publishedArticleUuid =
    safeParsePublicId('article', created.article.id) ?? created.article.id

  const updated = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .update(aiKbSuggestions)
      .set({
        status: 'approved',
        publishedArticleId: publishedArticleUuid,
        updatedAt: new Date()
      })
      .where(
        and(eq(aiKbSuggestions.workspaceId, workspaceId), eq(aiKbSuggestions.id, suggestionId))
      )
      .returning()
    return row ?? null
  })

  return updated
    ? { ok: true, data: { suggestion: mapSuggestion(updated) } }
    : { ok: false, statusCode: 404, error: 'Suggestion not found' }
}

export async function dismissAiKbSuggestion({
  dbClients,
  workspaceId,
  suggestionId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  suggestionId: string
  userId: string
}): Promise<AiServiceResult<{ suggestion: AiKbSuggestionDto }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'agent'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Agent role required' }

  const updated = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .update(aiKbSuggestions)
      .set({ status: 'dismissed', updatedAt: new Date() })
      .where(
        and(eq(aiKbSuggestions.workspaceId, workspaceId), eq(aiKbSuggestions.id, suggestionId))
      )
      .returning()
    return row ?? null
  })

  return updated
    ? { ok: true, data: { suggestion: mapSuggestion(updated) } }
    : { ok: false, statusCode: 404, error: 'Suggestion not found' }
}
