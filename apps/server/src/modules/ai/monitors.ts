import { runMonitorEvaluation } from '@subiza/ai'
import type { KeyRingConfig } from '@subiza/auth'
import {
  aiMonitorMatches,
  aiMonitors,
  and,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  gte,
  sql,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AiMonitorDto,
  type AiMonitorMatchDto,
  type AiMonitorTrendBucketDto,
  type ConversationChannel,
  generateUuidV7,
  toPublicId,
  type UpsertAiMonitorInput
} from '@subiza/shared'
import { requireWorkspaceAccess } from '../workspaces/service'
import { type AiServiceResult, loadConversationMessages, loadRuntime, recordUsage } from './service'

function mapMonitor(row: typeof aiMonitors.$inferSelect, matchCount?: number): AiMonitorDto {
  return {
    id: toPublicId('aiMonitor', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    descriptionPrompt: row.descriptionPrompt,
    excludePrompt: row.excludePrompt ?? null,
    enabled: row.enabled,
    lastBackfilledAt: row.lastBackfilledAt?.toISOString() ?? null,
    ...(matchCount !== undefined ? { matchCount } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listAiMonitors({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<AiServiceResult<{ monitors: AiMonitorDto[] }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Forbidden' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const monitors = await tx
      .select()
      .from(aiMonitors)
      .where(eq(aiMonitors.workspaceId, workspaceId))
      .orderBy(desc(aiMonitors.createdAt))
    const counts = await tx
      .select({
        monitorId: aiMonitorMatches.monitorId,
        count: sql<number>`count(*)::int`
      })
      .from(aiMonitorMatches)
      .where(eq(aiMonitorMatches.workspaceId, workspaceId))
      .groupBy(aiMonitorMatches.monitorId)
    return { monitors, counts }
  })

  const countMap = new Map(result.counts.map((c) => [c.monitorId, Number(c.count)]))
  return {
    ok: true,
    data: {
      monitors: result.monitors.map((m) => mapMonitor(m, countMap.get(m.id) ?? 0))
    }
  }
}

export async function createAiMonitor({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: UpsertAiMonitorInput
}): Promise<AiServiceResult<{ monitor: AiMonitorDto }, 403>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(aiMonitors)
      .values({
        id: generateUuidV7(),
        workspaceId,
        name: input.name,
        descriptionPrompt: input.descriptionPrompt,
        excludePrompt: input.excludePrompt ?? null,
        enabled: input.enabled,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    if (!created) throw new Error('Failed to create monitor')
    return created
  })

  return { ok: true, data: { monitor: mapMonitor(row, 0) } }
}

export async function updateAiMonitor({
  dbClients,
  workspaceId,
  monitorId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  monitorId: string
  userId: string
  input: UpsertAiMonitorInput
}): Promise<AiServiceResult<{ monitor: AiMonitorDto }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(aiMonitors)
      .set({
        name: input.name,
        descriptionPrompt: input.descriptionPrompt,
        excludePrompt: input.excludePrompt ?? null,
        enabled: input.enabled,
        updatedAt: new Date()
      })
      .where(and(eq(aiMonitors.workspaceId, workspaceId), eq(aiMonitors.id, monitorId)))
      .returning()
    return updated ?? null
  })

  return row
    ? { ok: true, data: { monitor: mapMonitor(row) } }
    : { ok: false, statusCode: 404, error: 'AI monitor not found' }
}

export async function deleteAiMonitor({
  dbClients,
  workspaceId,
  monitorId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  monitorId: string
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
      .delete(aiMonitors)
      .where(and(eq(aiMonitors.workspaceId, workspaceId), eq(aiMonitors.id, monitorId)))
      .returning({ id: aiMonitors.id })
    return row ?? null
  })

  return deleted
    ? { ok: true, data: { ok: true } }
    : { ok: false, statusCode: 404, error: 'AI monitor not found' }
}

export async function evaluateMonitorsForConversation({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  conversationId,
  onlyMonitorId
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
  onlyMonitorId?: string | undefined
}): Promise<{ evaluated: number; matched: number }> {
  const monitors = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(aiMonitors)
      .where(
        and(
          eq(aiMonitors.workspaceId, workspaceId),
          eq(aiMonitors.enabled, true),
          ...(onlyMonitorId ? [eq(aiMonitors.id, onlyMonitorId)] : [])
        )
      )
  )
  if (monitors.length === 0) return { evaluated: 0, matched: 0 }

  const runtime = await loadRuntime({ dbClients, keyConfig, env, workspaceId })
  if (!runtime || runtime.resolved.blockedReason || runtime.agent.autonomyMode === 'off') {
    return { evaluated: 0, matched: 0 }
  }

  const messages = await loadConversationMessages({
    dbClients,
    workspaceId,
    conversationId,
    includeInternal: false
  })
  if (messages.length === 0) return { evaluated: 0, matched: 0 }

  let matchedCount = 0
  for (const monitor of monitors) {
    try {
      const res = await runMonitorEvaluation({
        agent: runtime.agent,
        messages,
        descriptionPrompt: monitor.descriptionPrompt,
        excludePrompt: monitor.excludePrompt,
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
      if (res.matched) {
        matchedCount += 1
        await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
          tx
            .insert(aiMonitorMatches)
            .values({
              id: generateUuidV7(),
              workspaceId,
              monitorId: monitor.id,
              conversationId,
              matchedAt: new Date(),
              confidence: res.confidence,
              rationale: res.rationale
            })
            .onConflictDoUpdate({
              target: [
                aiMonitorMatches.workspaceId,
                aiMonitorMatches.monitorId,
                aiMonitorMatches.conversationId
              ],
              set: {
                confidence: res.confidence,
                rationale: res.rationale,
                matchedAt: new Date()
              }
            })
        )
      }
    } catch {
      // Skip failing monitor evaluations without blocking remaining monitors.
    }
  }

  return { evaluated: monitors.length, matched: matchedCount }
}

export async function backfillMonitorLast7Days({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  monitorId,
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
  monitorId: string
  userId: string
}): Promise<AiServiceResult<{ evaluated: number; matched: number }, 403 | 404>> {
  if (
    !(await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'admin'
    }))
  )
    return { ok: false, statusCode: 403, error: 'Admin role required' }

  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [monitor] = await tx
      .select()
      .from(aiMonitors)
      .where(and(eq(aiMonitors.workspaceId, workspaceId), eq(aiMonitors.id, monitorId)))
      .limit(1)
    if (!monitor) return null
    const convs = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), gte(conversations.updatedAt, since)))
      .orderBy(desc(conversations.updatedAt))
      .limit(100)
    return { monitor, convs }
  })

  if (!loaded) return { ok: false, statusCode: 404, error: 'AI monitor not found' }

  let totalMatched = 0
  for (const conv of loaded.convs) {
    const res = await evaluateMonitorsForConversation({
      dbClients,
      keyConfig,
      env,
      workspaceId,
      conversationId: conv.id,
      onlyMonitorId: monitorId
    })
    totalMatched += res.matched
  }

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(aiMonitors)
      .set({ lastBackfilledAt: new Date(), updatedAt: new Date() })
      .where(and(eq(aiMonitors.workspaceId, workspaceId), eq(aiMonitors.id, monitorId)))
  )

  return {
    ok: true,
    data: { evaluated: loaded.convs.length, matched: totalMatched }
  }
}

export async function getMonitorMatchesWithTrends({
  dbClients,
  workspaceId,
  monitorId,
  userId,
  granularity = 'day'
}: {
  dbClients: DbClients
  workspaceId: string
  monitorId: string
  userId: string
  granularity?: 'hour' | 'day' | undefined
}): Promise<
  AiServiceResult<
    {
      monitor: AiMonitorDto
      matches: AiMonitorMatchDto[]
      trends: AiMonitorTrendBucketDto[]
    },
    403 | 404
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

  const data = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [monitor] = await tx
      .select()
      .from(aiMonitors)
      .where(and(eq(aiMonitors.workspaceId, workspaceId), eq(aiMonitors.id, monitorId)))
      .limit(1)
    if (!monitor) return null

    const rows = await tx
      .select({
        match: aiMonitorMatches,
        subject: conversations.subject,
        channel: conversations.channel,
        status: conversations.status,
        contactName: contacts.name
      })
      .from(aiMonitorMatches)
      .innerJoin(conversations, eq(aiMonitorMatches.conversationId, conversations.id))
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .where(
        and(
          eq(aiMonitorMatches.workspaceId, workspaceId),
          eq(aiMonitorMatches.monitorId, monitorId)
        )
      )
      .orderBy(desc(aiMonitorMatches.matchedAt))
      .limit(100)

    return { monitor, rows }
  })

  if (!data) return { ok: false, statusCode: 404, error: 'AI monitor not found' }

  const bucketCounts = new Map<string, number>()
  const matches: AiMonitorMatchDto[] = data.rows.map((r) => {
    const iso = r.match.matchedAt.toISOString()
    const bucketKey = granularity === 'hour' ? `${iso.slice(0, 13)}:00` : iso.slice(0, 10)
    bucketCounts.set(bucketKey, (bucketCounts.get(bucketKey) ?? 0) + 1)
    return {
      id: toPublicId('aiMonitorMatch', r.match.id),
      workspaceId: toPublicId('workspace', r.match.workspaceId),
      monitorId: toPublicId('aiMonitor', r.match.monitorId),
      conversationId: toPublicId('conversation', r.match.conversationId),
      conversationSubject: r.subject ?? null,
      contactName: r.contactName ?? null,
      channel: r.channel as ConversationChannel,
      status: r.status,
      matchedAt: iso,
      confidence: r.match.confidence,
      rationale: r.match.rationale ?? null
    }
  })

  const trends: AiMonitorTrendBucketDto[] = [...bucketCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, count]) => ({ bucket, count }))

  return {
    ok: true,
    data: {
      monitor: mapMonitor(data.monitor, matches.length),
      matches,
      trends
    }
  }
}
