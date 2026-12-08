import {
  aiAgents,
  analyticsDailyMetrics,
  analyticsDimensionDaily,
  analyticsDimensionHourly,
  analyticsHourlyMetrics,
  and,
  asc,
  contacts,
  conversations,
  csatRatings,
  type DbClients,
  desc,
  eq,
  gte,
  inArray,
  lte,
  slaPolicies,
  sql,
  teams,
  users,
  withWorkspace,
  workspaceLabels,
  workspaceMembers
} from '@subiza/db'
import {
  type AnalyticsAiHandoffResponseDto,
  type AnalyticsCsatQuery,
  type AnalyticsCsatResponseDto,
  type AnalyticsDashboardQuery,
  type AnalyticsDimensionQuery,
  type AnalyticsDimensionResponseDto,
  type AnalyticsDimensionRowDto,
  type AnalyticsDimensionType,
  type AnalyticsLiveViewResponseDto,
  type AnalyticsSlaBreachQuery,
  type AnalyticsSlaBreachResponseDto,
  toPublicId
} from '@subiza/shared'

interface MetricTotals {
  conversationsOpened: number
  conversationsResolved: number
  reopenedCount?: number | undefined
  aiDeflected: number
  humanEscalated: number
  frtSumMs: number
  frtCount: number
  resSumMs: number
  resCount: number
  slaMetCount: number
  slaBreachCount: number
  aiTokensTotal: number
  aiCostUsdSum: number
  csatSum: number
  csatCount: number
}

function emptyTotals(): Required<MetricTotals> {
  return {
    conversationsOpened: 0,
    conversationsResolved: 0,
    reopenedCount: 0,
    aiDeflected: 0,
    humanEscalated: 0,
    frtSumMs: 0,
    frtCount: 0,
    resSumMs: 0,
    resCount: 0,
    slaMetCount: 0,
    slaBreachCount: 0,
    aiTokensTotal: 0,
    aiCostUsdSum: 0,
    csatSum: 0,
    csatCount: 0
  }
}

export function formatMetricTotals(input: MetricTotals) {
  return {
    conversationsOpened: input.conversationsOpened,
    conversationsResolved: input.conversationsResolved,
    ...(input.reopenedCount !== undefined ? { reopenedCount: input.reopenedCount } : {}),
    aiDeflected: input.aiDeflected,
    humanEscalated: input.humanEscalated,
    avgFirstResponseMs: input.frtCount ? Math.round(input.frtSumMs / input.frtCount) : null,
    avgResolutionMs: input.resCount ? Math.round(input.resSumMs / input.resCount) : null,
    slaPercent:
      input.slaMetCount + input.slaBreachCount
        ? Math.round((input.slaMetCount / (input.slaMetCount + input.slaBreachCount)) * 1000) / 10
        : null,
    aiDeflectionPercent:
      input.aiDeflected + input.humanEscalated
        ? Math.round((input.aiDeflected / (input.aiDeflected + input.humanEscalated)) * 1000) / 10
        : null,
    aiTokensTotal: input.aiTokensTotal,
    aiCostUsd: Math.round(input.aiCostUsdSum * 10_000) / 10_000,
    csatAverage: input.csatCount ? Math.round((input.csatSum / input.csatCount) * 100) / 100 : null,
    csatCount: input.csatCount
  }
}

function resolveDateRange(fromStr?: string | undefined, toStr?: string | undefined) {
  const to = toStr ? new Date(toStr) : new Date()
  const from = fromStr ? new Date(fromStr) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000)
  return { from, to }
}

export async function getDashboardAnalytics({
  dbClients,
  workspaceId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  query: AnalyticsDashboardQuery
}) {
  const { from, to } = resolveDateRange(query.from, query.to)
  const hoursMode = query.hoursMode ?? 'calendar'
  const table = query.granularity === 'hour' ? analyticsHourlyMetrics : analyticsDailyMetrics
  const bucketCol =
    query.granularity === 'hour'
      ? analyticsHourlyMetrics.bucketHour
      : analyticsDailyMetrics.bucketDay
  const dimTable = query.granularity === 'hour' ? analyticsDimensionHourly : analyticsDimensionDaily

  const { rows, dimRows, p50FirstResponseMs, p95FirstResponseMs } = await withWorkspace(
    { db: dbClients.appDb, workspaceId },
    async (tx) => {
      const metricRows = await tx
        .select()
        .from(table)
        .where(
          and(
            eq(table.workspaceId, workspaceId),
            gte(bucketCol, from),
            lte(bucketCol, to),
            ...(query.channel ? [eq(table.channel, query.channel)] : [])
          )
        )
        .orderBy(asc(bucketCol))

      const channelDimRows = await tx
        .select({
          bucketAt: dimTable.bucketAt,
          dimensionKey: dimTable.dimensionKey,
          reopenedCount: dimTable.reopenedCount,
          frtBizSumMs: dimTable.frtBizSumMs,
          frtCount: dimTable.frtCount,
          resBizSumMs: dimTable.resBizSumMs,
          resCount: dimTable.resCount
        })
        .from(dimTable)
        .where(
          and(
            eq(dimTable.workspaceId, workspaceId),
            eq(dimTable.dimensionType, 'channel'),
            gte(dimTable.bucketAt, from),
            lte(dimTable.bucketAt, to),
            ...(query.channel ? [eq(dimTable.dimensionKey, query.channel)] : [])
          )
        )

      const percentileResult = await tx.execute(sql`
        select
          percentile_cont(0.5) within group (order by extract(epoch from (first_responded_at - created_at)) * 1000)::float8 as p50,
          percentile_cont(0.95) within group (order by extract(epoch from (first_responded_at - created_at)) * 1000)::float8 as p95
        from conversations
        where workspace_id = ${workspaceId}
          and first_responded_at is not null
          and first_responded_at >= ${from}
          and first_responded_at <= ${to}
          ${query.channel ? sql`and channel = ${query.channel}` : sql``}
      `)
      const pctRow = percentileResult.rows[0] as { p50?: unknown; p95?: unknown } | undefined
      return {
        rows: metricRows,
        dimRows: channelDimRows,
        p50FirstResponseMs: pctRow?.p50 != null ? Math.round(Number(pctRow.p50)) : null,
        p95FirstResponseMs: pctRow?.p95 != null ? Math.round(Number(pctRow.p95)) : null
      }
    }
  )

  const dimLookup = new Map<string, (typeof dimRows)[number]>()
  for (const d of dimRows) {
    dimLookup.set(`${d.bucketAt.toISOString()}|${d.dimensionKey}`, d)
  }

  const totals = emptyTotals()
  const series = rows.map((row) => {
    const bucketDate =
      bucketCol === analyticsHourlyMetrics.bucketHour
        ? (row as typeof analyticsHourlyMetrics.$inferSelect).bucketHour
        : (row as typeof analyticsDailyMetrics.$inferSelect).bucketDay
    const dim = dimLookup.get(`${bucketDate.toISOString()}|${row.channel}`)
    const pointMetrics: Required<MetricTotals> = {
      conversationsOpened: Number(row.conversationsOpened ?? 0),
      conversationsResolved: Number(row.conversationsResolved ?? 0),
      reopenedCount: Number(dim?.reopenedCount ?? 0),
      aiDeflected: Number(row.aiDeflected ?? 0),
      humanEscalated: Number(row.humanEscalated ?? 0),
      frtSumMs:
        hoursMode === 'business' && dim ? Number(dim.frtBizSumMs) : Number(row.frtSumMs ?? 0),
      frtCount: Number(row.frtCount ?? 0),
      resSumMs:
        hoursMode === 'business' && dim ? Number(dim.resBizSumMs) : Number(row.resSumMs ?? 0),
      resCount: Number(row.resCount ?? 0),
      slaMetCount: Number(row.slaMetCount ?? 0),
      slaBreachCount: Number(row.slaBreachCount ?? 0),
      aiTokensTotal: Number(row.aiTokensTotal ?? 0),
      aiCostUsdSum: Number(row.aiCostUsdSum ?? 0),
      csatSum: Number(row.csatSum ?? 0),
      csatCount: Number(row.csatCount ?? 0)
    }
    for (const key of Object.keys(totals) as Array<keyof Required<MetricTotals>>) {
      totals[key] = (totals[key] ?? 0) + (pointMetrics[key] ?? 0)
    }
    return {
      bucketStart: bucketDate.toISOString(),
      channel: row.channel,
      ...formatMetricTotals(pointMetrics)
    }
  })

  return {
    range: {
      from: from.toISOString(),
      to: to.toISOString(),
      granularity: query.granularity,
      hoursMode
    },
    totals: {
      ...formatMetricTotals(totals),
      p50FirstResponseMs,
      p95FirstResponseMs
    },
    series
  }
}

async function resolveDimensionDisplayNames(
  workspaceId: string,
  dimensionType: AnalyticsDimensionType,
  keys: string[],
  dbClients: DbClients
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  if (keys.length === 0) return names

  if (dimensionType === 'channel' || dimensionType === 'label') {
    if (dimensionType === 'label') {
      const labelRows = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
        tx
          .select({ slug: workspaceLabels.slug, title: workspaceLabels.title })
          .from(workspaceLabels)
          .where(eq(workspaceLabels.workspaceId, workspaceId))
      )
      for (const l of labelRows) names.set(l.slug, l.title)
    }
    return names
  }

  const uuidKeys = keys.filter((k) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)
  )

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (dimensionType === 'agent') {
      names.set('unassigned', 'Unassigned')
      if (uuidKeys.length > 0) {
        const rows = await tx
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, uuidKeys))
        for (const r of rows) names.set(r.id, r.name)
      }
    } else if (dimensionType === 'team' && uuidKeys.length > 0) {
      const rows = await tx
        .select({ id: teams.id, name: teams.name })
        .from(teams)
        .where(and(eq(teams.workspaceId, workspaceId), inArray(teams.id, uuidKeys)))
      for (const r of rows) names.set(r.id, r.name)
    } else if (dimensionType === 'sla_policy' && uuidKeys.length > 0) {
      const rows = await tx
        .select({ id: slaPolicies.id, name: slaPolicies.name })
        .from(slaPolicies)
        .where(and(eq(slaPolicies.workspaceId, workspaceId), inArray(slaPolicies.id, uuidKeys)))
      for (const r of rows) names.set(r.id, r.name)
    } else if (dimensionType === 'ai_assistant') {
      const rows = await tx
        .select({ id: aiAgents.id, name: aiAgents.name })
        .from(aiAgents)
        .where(eq(aiAgents.workspaceId, workspaceId))
      for (const r of rows) {
        names.set(r.id, r.name)
        names.set(r.name, r.name)
      }
    }
  })

  return names
}

export async function getDimensionalAnalytics({
  dbClients,
  workspaceId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  query: AnalyticsDimensionQuery
}): Promise<AnalyticsDimensionResponseDto> {
  const { from, to } = resolveDateRange(query.from, query.to)
  const hoursMode = query.hoursMode ?? 'calendar'
  const table = query.granularity === 'hour' ? analyticsDimensionHourly : analyticsDimensionDaily

  const grouped = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select({
        dimensionKey: table.dimensionKey,
        conversationsOpened: sql<number>`COALESCE(SUM(${table.conversationsOpened}), 0)::int`,
        conversationsResolved: sql<number>`COALESCE(SUM(${table.conversationsResolved}), 0)::int`,
        reopenedCount: sql<number>`COALESCE(SUM(${table.reopenedCount}), 0)::int`,
        frtCalSumMs: sql<number>`COALESCE(SUM(${table.frtCalSumMs}), 0)::bigint`,
        frtBizSumMs: sql<number>`COALESCE(SUM(${table.frtBizSumMs}), 0)::bigint`,
        frtCount: sql<number>`COALESCE(SUM(${table.frtCount}), 0)::int`,
        resCalSumMs: sql<number>`COALESCE(SUM(${table.resCalSumMs}), 0)::bigint`,
        resBizSumMs: sql<number>`COALESCE(SUM(${table.resBizSumMs}), 0)::bigint`,
        resCount: sql<number>`COALESCE(SUM(${table.resCount}), 0)::int`,
        slaMetCount: sql<number>`COALESCE(SUM(${table.slaMetCount}), 0)::int`,
        slaBreachCount: sql<number>`COALESCE(SUM(${table.slaBreachCount}), 0)::int`,
        aiResolvedCount: sql<number>`COALESCE(SUM(${table.aiResolvedCount}), 0)::int`,
        aiHandedOffCount: sql<number>`COALESCE(SUM(${table.aiHandedOffCount}), 0)::int`,
        csatSum: sql<number>`COALESCE(SUM(${table.csatSum}), 0)::int`,
        csatCount: sql<number>`COALESCE(SUM(${table.csatCount}), 0)::int`
      })
      .from(table)
      .where(
        and(
          eq(table.workspaceId, workspaceId),
          eq(table.dimensionType, query.dimensionType),
          gte(table.bucketAt, from),
          lte(table.bucketAt, to)
        )
      )
      .groupBy(table.dimensionKey)
  })

  const displayNames = await resolveDimensionDisplayNames(
    workspaceId,
    query.dimensionType,
    grouped.map((g) => g.dimensionKey),
    dbClients
  )

  const rows: AnalyticsDimensionRowDto[] = grouped
    .map((g) => {
      const frtSum = hoursMode === 'business' ? Number(g.frtBizSumMs) : Number(g.frtCalSumMs)
      const resSum = hoursMode === 'business' ? Number(g.resBizSumMs) : Number(g.resCalSumMs)
      const slaTotal = Number(g.slaMetCount) + Number(g.slaBreachCount)
      return {
        dimensionKey: g.dimensionKey,
        displayName: displayNames.get(g.dimensionKey) ?? g.dimensionKey,
        conversationsOpened: Number(g.conversationsOpened),
        conversationsResolved: Number(g.conversationsResolved),
        reopenedCount: Number(g.reopenedCount),
        avgFirstResponseMs: g.frtCount ? Math.round(frtSum / Number(g.frtCount)) : null,
        avgResolutionMs: g.resCount ? Math.round(resSum / Number(g.resCount)) : null,
        slaMetCount: Number(g.slaMetCount),
        slaBreachCount: Number(g.slaBreachCount),
        slaPercent: slaTotal ? Math.round((Number(g.slaMetCount) / slaTotal) * 1000) / 10 : null,
        aiResolvedCount: Number(g.aiResolvedCount),
        aiHandedOffCount: Number(g.aiHandedOffCount),
        csatAverage: g.csatCount
          ? Math.round((Number(g.csatSum) / Number(g.csatCount)) * 100) / 100
          : null,
        csatCount: Number(g.csatCount)
      }
    })
    .sort((a, b) => b.conversationsOpened - a.conversationsOpened)

  return {
    dimensionType: query.dimensionType,
    hoursMode,
    range: { from: from.toISOString(), to: to.toISOString(), granularity: query.granularity },
    rows
  }
}

export async function getLiveAnalytics({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}): Promise<AnalyticsLiveViewResponseDto> {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [countsRow] = await tx
      .select({
        open: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} = 'open')::int`,
        pendingAi: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} = 'pending_ai')::int`,
        unassigned: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} IN ('open', 'pending_ai') AND ${conversations.assigneeId} IS NULL)::int`,
        unattended: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} IN ('open', 'pending_ai') AND ${conversations.firstRespondedAt} IS NULL)::int`
      })
      .from(conversations)
      .where(eq(conversations.workspaceId, workspaceId))

    const memberRows = await tx
      .select({
        userId: workspaceMembers.userId,
        name: users.name,
        email: users.email,
        presenceStatus: workspaceMembers.presenceStatus,
        maxConcurrentChats: workspaceMembers.maxConcurrentChats,
        activeChats: sql<number>`(
          SELECT COUNT(*)::int FROM conversations c
          WHERE c.workspace_id = ${workspaceId}
            AND c.assignee_id = ${workspaceMembers.userId}
            AND c.status IN ('open', 'pending_ai')
        )`
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(users.name))

    const teamRows = await tx
      .select({
        teamId: teams.id,
        name: teams.name,
        openChats: sql<number>`(
          SELECT COUNT(*)::int FROM conversations c
          WHERE c.workspace_id = ${workspaceId}
            AND c.team_id = ${teams.id}
            AND c.status IN ('open', 'pending_ai')
        )`,
        unassignedChats: sql<number>`(
          SELECT COUNT(*)::int FROM conversations c
          WHERE c.workspace_id = ${workspaceId}
            AND c.team_id = ${teams.id}
            AND c.assignee_id IS NULL
            AND c.status IN ('open', 'pending_ai')
        )`
      })
      .from(teams)
      .where(eq(teams.workspaceId, workspaceId))
      .orderBy(asc(teams.name))

    return {
      generatedAt: new Date().toISOString(),
      counts: {
        open: Number(countsRow?.open ?? 0),
        pendingAi: Number(countsRow?.pendingAi ?? 0),
        unassigned: Number(countsRow?.unassigned ?? 0),
        unattended: Number(countsRow?.unattended ?? 0)
      },
      agents: memberRows.map((m) => ({
        userId: toPublicId('user', m.userId),
        name: m.name,
        email: m.email,
        presenceStatus: m.presenceStatus,
        maxConcurrentChats: Number(m.maxConcurrentChats),
        activeChats: Number(m.activeChats ?? 0)
      })),
      teams: teamRows.map((t) => ({
        teamId: toPublicId('team', t.teamId),
        name: t.name,
        openChats: Number(t.openChats ?? 0),
        unassignedChats: Number(t.unassignedChats ?? 0)
      }))
    }
  })
}

export async function getSlaBreachReport({
  dbClients,
  workspaceId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  query: AnalyticsSlaBreachQuery
}): Promise<AnalyticsSlaBreachResponseDto> {
  const { from, to } = resolveDateRange(query.from, query.to)
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select({
        id: conversations.id,
        subject: conversations.subject,
        channel: conversations.channel,
        priority: conversations.priority,
        status: conversations.status,
        assigneeName: users.name,
        firstResponseDueAt: conversations.firstResponseDueAt,
        firstRespondedAt: conversations.firstRespondedAt,
        resolutionDueAt: conversations.resolutionDueAt,
        resolvedAt: conversations.resolvedAt,
        createdAt: conversations.createdAt
      })
      .from(conversations)
      .leftJoin(users, eq(conversations.assigneeId, users.id))
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          gte(conversations.createdAt, from),
          lte(conversations.createdAt, to),
          ...(query.channel ? [eq(conversations.channel, query.channel)] : []),
          ...(query.priority ? [eq(conversations.priority, query.priority)] : []),
          sql`(
            (${conversations.firstResponseDueAt} IS NOT NULL AND COALESCE(${conversations.firstRespondedAt}, now()) > ${conversations.firstResponseDueAt})
            OR
            (${conversations.resolutionDueAt} IS NOT NULL AND COALESCE(${conversations.resolvedAt}, now()) > ${conversations.resolutionDueAt})
          )`
        )
      )
      .orderBy(desc(conversations.createdAt))
      .limit(query.limit)
  })

  const now = new Date()
  return {
    breaches: rows.map((row) => {
      const frtBreached = Boolean(
        row.firstResponseDueAt && (row.firstRespondedAt ?? now) > row.firstResponseDueAt
      )
      const resBreached = Boolean(
        row.resolutionDueAt && (row.resolvedAt ?? now) > row.resolutionDueAt
      )
      const breachType: 'first_response' | 'resolution' | 'both' =
        frtBreached && resBreached ? 'both' : frtBreached ? 'first_response' : 'resolution'
      return {
        conversationId: toPublicId('conversation', row.id),
        subject: row.subject ?? null,
        channel: row.channel,
        priority: row.priority,
        status: row.status,
        assigneeName: row.assigneeName ?? null,
        breachType,
        firstResponseDueAt: row.firstResponseDueAt?.toISOString() ?? null,
        firstRespondedAt: row.firstRespondedAt?.toISOString() ?? null,
        resolutionDueAt: row.resolutionDueAt?.toISOString() ?? null,
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString()
      }
    })
  }
}

export async function getCsatReport({
  dbClients,
  workspaceId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  query: AnalyticsCsatQuery
}): Promise<AnalyticsCsatResponseDto> {
  const { from, to } = resolveDateRange(query.from, query.to)
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const histogramRows = await tx
      .select({
        score: csatRatings.score,
        count: sql<number>`COUNT(*)::int`
      })
      .from(csatRatings)
      .where(
        and(
          eq(csatRatings.workspaceId, workspaceId),
          gte(csatRatings.submittedAt, from),
          lte(csatRatings.submittedAt, to)
        )
      )
      .groupBy(csatRatings.score)

    const countByScore = new Map<number, number>()
    let totalCount = 0
    let sumScore = 0
    for (const h of histogramRows) {
      const c = Number(h.count)
      countByScore.set(h.score, c)
      totalCount += c
      sumScore += h.score * c
    }

    const responses = await tx
      .select({
        id: csatRatings.id,
        conversationId: csatRatings.conversationId,
        contactName: contacts.name,
        channel: csatRatings.channel,
        score: csatRatings.score,
        comment: csatRatings.comment,
        submittedAt: csatRatings.submittedAt
      })
      .from(csatRatings)
      .leftJoin(contacts, eq(csatRatings.contactId, contacts.id))
      .where(
        and(
          eq(csatRatings.workspaceId, workspaceId),
          gte(csatRatings.submittedAt, from),
          lte(csatRatings.submittedAt, to),
          ...(query.score !== undefined ? [eq(csatRatings.score, query.score)] : [])
        )
      )
      .orderBy(desc(csatRatings.submittedAt))
      .limit(query.limit)

    return {
      average: totalCount > 0 ? Math.round((sumScore / totalCount) * 100) / 100 : null,
      totalCount,
      histogram: [5, 4, 3, 2, 1].map((score) => ({
        score,
        count: countByScore.get(score) ?? 0
      })),
      responses: responses.map((r) => ({
        id: toPublicId('csatRating', r.id),
        conversationId: toPublicId('conversation', r.conversationId),
        contactName: r.contactName ?? null,
        channel: r.channel,
        score: r.score,
        comment: r.comment ?? null,
        submittedAt: r.submittedAt.toISOString()
      }))
    }
  })
}

export async function getAiHandoffReport({
  dbClients,
  workspaceId,
  fromStr,
  toStr
}: {
  dbClients: DbClients
  workspaceId: string
  fromStr?: string | undefined
  toStr?: string | undefined
}): Promise<AnalyticsAiHandoffResponseDto> {
  const { from, to } = resolveDateRange(fromStr, toStr)
  const [reasonRows, assistantsResult] = await Promise.all([
    withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
      tx
        .select({
          reason: sql<string>`COALESCE(NULLIF(TRIM(${conversations.aiHandoffReason}), ''), 'unspecified')`,
          count: sql<number>`COUNT(*)::int`
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            gte(conversations.createdAt, from),
            lte(conversations.createdAt, to),
            sql`${conversations.aiHandoffReason} IS NOT NULL`
          )
        )
        .groupBy(sql`COALESCE(NULLIF(TRIM(${conversations.aiHandoffReason}), ''), 'unspecified')`)
        .orderBy(desc(sql`COUNT(*)`))
    ),
    getDimensionalAnalytics({
      dbClients,
      workspaceId,
      query: {
        dimensionType: 'ai_assistant',
        from: from.toISOString(),
        to: to.toISOString(),
        granularity: 'day',
        hoursMode: 'calendar'
      }
    })
  ])

  let aiResolvedCount = 0
  let aiHandedOffCount = 0
  for (const row of assistantsResult.rows) {
    aiResolvedCount += row.aiResolvedCount
    aiHandedOffCount += row.aiHandedOffCount
  }
  const totalHandled = aiResolvedCount + aiHandedOffCount

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    totals: {
      aiResolvedCount,
      aiHandedOffCount,
      deflectionPercent:
        totalHandled > 0 ? Math.round((aiResolvedCount / totalHandled) * 1000) / 10 : null
    },
    reasons: reasonRows.map((r) => ({ reason: r.reason, count: Number(r.count) })),
    assistants: assistantsResult.rows
  }
}
