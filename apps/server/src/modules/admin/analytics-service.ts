import type { KeyRingConfig } from '@subiza/auth'
import {
  aiUsageLedger,
  analyticsDailyMetrics,
  analyticsHourlyMetrics,
  and,
  channelConnections,
  conversations,
  type DbClients,
  eq,
  gte,
  kbSources,
  lte,
  platformAiProviders,
  sql,
  users,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import type {
  AdminAiEconomicsDto,
  AdminAnalyticsOverviewDto,
  AdminAttentionItem,
  AdminOverviewDto
} from '@subiza/shared'
import { toPublicId } from '@subiza/shared'
import { loadPlatformAiState, resolveRoutingProfileForWorkspace } from '../ai/managed-runtime'
import { getAdminGatewayCredits } from './ai-service'

export async function getAdminOverview({
  dbClients,
  keyConfig,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
}): Promise<AdminOverviewDto> {
  const now = new Date()
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const [
    wsCountRow,
    userCountRow,
    activeWsRow,
    convRow,
    deflectRow,
    mtdSpendRow,
    todaySpendRow,
    latencyAndErrorRow,
    unhealthyProviders,
    erroredChannels,
    erroredSources,
    state,
    gatewayCredits
  ] = await Promise.all([
    dbClients.adminDb.select({ count: sql<number>`count(*)::int` }).from(workspaces),
    dbClients.adminDb.select({ count: sql<number>`count(*)::int` }).from(users),
    dbClients.adminDb
      .select({ count: sql<number>`count(distinct ${conversations.workspaceId})::int` })
      .from(conversations)
      .where(gte(conversations.updatedAt, sevenDaysAgo)),
    dbClients.adminDb
      .select({ count: sql<number>`count(*)::int` })
      .from(conversations)
      .where(gte(conversations.createdAt, thirtyDaysAgo)),
    dbClients.adminDb
      .select({
        deflected: sql<number>`COALESCE(SUM(${analyticsDailyMetrics.aiDeflected}), 0)::int`,
        resolved: sql<number>`COALESCE(SUM(${analyticsDailyMetrics.conversationsResolved}), 0)::int`
      })
      .from(analyticsDailyMetrics)
      .where(
        and(
          eq(analyticsDailyMetrics.channel, 'all'),
          gte(analyticsDailyMetrics.bucketDay, thirtyDaysAgo)
        )
      ),
    dbClients.adminDb
      .select({ spend: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8` })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, monthStart)),
    dbClients.adminDb
      .select({ spend: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8` })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, dayStart)),
    dbClients.adminDb
      .select({
        p95: sql<
          number | null
        >`percentile_cont(0.95) WITHIN GROUP (ORDER BY ${aiUsageLedger.latencyMs})::int`,
        total: sql<number>`count(*)::int`,
        fallbacks: sql<number>`COALESCE(SUM(CASE WHEN ${aiUsageLedger.fallbackUsed} THEN 1 ELSE 0 END), 0)::int`
      })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, sevenDaysAgo)),
    dbClients.adminDb
      .select()
      .from(platformAiProviders)
      .where(
        and(eq(platformAiProviders.enabled, true), eq(platformAiProviders.healthStatus, 'error'))
      ),
    dbClients.adminDb
      .select({
        id: channelConnections.id,
        name: channelConnections.name,
        provider: channelConnections.provider,
        workspaceId: channelConnections.workspaceId,
        metadataJson: channelConnections.metadataJson
      })
      .from(channelConnections)
      .where(eq(channelConnections.status, 'error'))
      .limit(5),
    dbClients.adminDb
      .select({
        id: kbSources.id,
        name: kbSources.name,
        type: kbSources.type,
        workspaceId: kbSources.workspaceId,
        lastError: kbSources.lastError
      })
      .from(kbSources)
      .where(eq(kbSources.syncStatus, 'error'))
      .limit(5),
    loadPlatformAiState({ dbClients, keyConfig, env }),
    getAdminGatewayCredits({ dbClients, keyConfig, env })
  ])

  const deflected = Number(deflectRow[0]?.deflected ?? 0)
  const resolved = Number(deflectRow[0]?.resolved ?? 0)
  const totalReq = Number(latencyAndErrorRow[0]?.total ?? 0)
  const fallbackCount = Number(latencyAndErrorRow[0]?.fallbacks ?? 0)

  const attention: AdminAttentionItem[] = []

  if (!gatewayCredits.configured) {
    attention.push({
      id: 'gateway-unconfigured',
      severity: 'critical',
      kind: 'provider',
      title: 'Vercel AI Gateway API key missing',
      detail: 'Configure your Vercel AI Gateway API key to power Cloud Managed AI models.',
      targetPath: '/ai'
    })
  }

  for (const prov of unhealthyProviders) {
    attention.push({
      id: `provider-${prov.provider}`,
      severity: 'critical',
      kind: 'provider',
      title: `AI provider unhealthy: ${prov.displayName}`,
      detail: prov.lastError ?? 'Last health check failed',
      targetPath: '/ai'
    })
  }

  // Check workspaces approaching or exceeding monthly AI budget
  const wsRows = await dbClients.adminDb
    .select({
      id: workspaces.id,
      name: workspaces.name,
      slug: workspaces.slug,
      planTier: workspaces.planTier,
      aiPolicyJson: workspaces.aiPolicyJson
    })
    .from(workspaces)
    .limit(200)

  const wsSpendRows = await dbClients.adminDb
    .select({
      workspaceId: aiUsageLedger.workspaceId,
      spend: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`
    })
    .from(aiUsageLedger)
    .where(gte(aiUsageLedger.createdAt, monthStart))
    .groupBy(aiUsageLedger.workspaceId)

  const spendMap = new Map(wsSpendRows.map((row) => [row.workspaceId, Number(row.spend)]))

  for (const ws of wsRows) {
    const profile = resolveRoutingProfileForWorkspace({
      state,
      workspaceId: ws.id,
      planTier: ws.planTier
    })
    const budget = ws.aiPolicyJson?.monthlyBudgetUsdOverride ?? profile.quota.monthlyBudgetUsd
    const spend = spendMap.get(ws.id) ?? 0
    if (budget && budget > 0 && spend >= budget * 0.8) {
      attention.push({
        id: `quota-${ws.id}`,
        severity: spend >= budget ? 'critical' : 'warning',
        kind: 'quota',
        title: `${ws.name} (${ws.slug}) at ${Math.round((spend / budget) * 100)}% of AI budget`,
        detail: `$${spend.toFixed(2)} / $${budget.toFixed(2)} monthly budget used`,
        targetPath: `/workspaces/${toPublicId('workspace', ws.id)}`
      })
    }
  }

  for (const ch of erroredChannels) {
    attention.push({
      id: `ch-${ch.id}`,
      severity: 'warning',
      kind: 'sync',
      title: `Channel sync error (${ch.provider}): ${ch.name}`,
      detail: ch.metadataJson.lastError ?? 'Connection error',
      targetPath: `/workspaces/${toPublicId('workspace', ch.workspaceId)}`
    })
  }

  for (const src of erroredSources) {
    attention.push({
      id: `src-${src.id}`,
      severity: 'warning',
      kind: 'sync',
      title: `KB source sync failed (${src.type}): ${src.name}`,
      detail: src.lastError ?? 'Sync error',
      targetPath: `/workspaces/${toPublicId('workspace', src.workspaceId)}`
    })
  }

  return {
    kpis: {
      totalWorkspaces: Number(wsCountRow[0]?.count ?? 0),
      activeWorkspaces7d: Number(activeWsRow[0]?.count ?? 0),
      totalUsers: Number(userCountRow[0]?.count ?? 0),
      conversations30d: Number(convRow[0]?.count ?? 0),
      aiDeflectionPercent30d: resolved > 0 ? Math.round((deflected / resolved) * 1000) / 10 : null,
      mtdAiSpendUsd: Number(mtdSpendRow[0]?.spend ?? 0),
      todayAiSpendUsd: Number(todaySpendRow[0]?.spend ?? 0),
      p95LatencyMs: latencyAndErrorRow[0]?.p95 ?? null,
      aiErrorOrFallbackRatePercent:
        totalReq > 0 ? Math.round((fallbackCount / totalReq) * 1000) / 10 : 0
    },
    killSwitch: state.killSwitch,
    gatewayCredits,
    attention: attention.slice(0, 15)
  }
}

export async function getAdminAnalyticsOverview({
  dbClients,
  granularity,
  days,
  planTier
}: {
  dbClients: DbClients
  granularity: 'hour' | 'day'
  days: number
  planTier?: string | undefined
}): Promise<AdminAnalyticsOverviewDto> {
  const to = new Date()
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000)

  if (granularity === 'hour') {
    const rows = await dbClients.adminDb
      .select({
        bucketHour: analyticsHourlyMetrics.bucketHour,
        conversationsOpened: analyticsHourlyMetrics.conversationsOpened,
        conversationsResolved: analyticsHourlyMetrics.conversationsResolved,
        aiDeflected: analyticsHourlyMetrics.aiDeflected,
        humanEscalated: analyticsHourlyMetrics.humanEscalated,
        frtSumMs: analyticsHourlyMetrics.frtSumMs,
        frtCount: analyticsHourlyMetrics.frtCount,
        resSumMs: analyticsHourlyMetrics.resSumMs,
        resCount: analyticsHourlyMetrics.resCount,
        slaMetCount: analyticsHourlyMetrics.slaMetCount,
        slaBreachCount: analyticsHourlyMetrics.slaBreachCount,
        aiTokensTotal: analyticsHourlyMetrics.aiTokensTotal,
        aiCostUsdSum: analyticsHourlyMetrics.aiCostUsdSum,
        csatSum: analyticsHourlyMetrics.csatSum,
        csatCount: analyticsHourlyMetrics.csatCount,
        wsPlanTier: workspaces.planTier
      })
      .from(analyticsHourlyMetrics)
      .innerJoin(workspaces, eq(analyticsHourlyMetrics.workspaceId, workspaces.id))
      .where(
        and(
          eq(analyticsHourlyMetrics.channel, 'all'),
          gte(analyticsHourlyMetrics.bucketHour, from),
          lte(analyticsHourlyMetrics.bucketHour, to)
        )
      )

    const filtered =
      planTier && planTier !== 'all' ? rows.filter((r) => r.wsPlanTier === planTier) : rows
    return aggregateSeries(
      filtered.map((r) => ({ ...r, bucket: r.bucketHour })),
      from,
      to,
      'hour'
    )
  }

  const rows = await dbClients.adminDb
    .select({
      bucketDay: analyticsDailyMetrics.bucketDay,
      conversationsOpened: analyticsDailyMetrics.conversationsOpened,
      conversationsResolved: analyticsDailyMetrics.conversationsResolved,
      aiDeflected: analyticsDailyMetrics.aiDeflected,
      humanEscalated: analyticsDailyMetrics.humanEscalated,
      frtSumMs: analyticsDailyMetrics.frtSumMs,
      frtCount: analyticsDailyMetrics.frtCount,
      resSumMs: analyticsDailyMetrics.resSumMs,
      resCount: analyticsDailyMetrics.resCount,
      slaMetCount: analyticsDailyMetrics.slaMetCount,
      slaBreachCount: analyticsDailyMetrics.slaBreachCount,
      aiTokensTotal: analyticsDailyMetrics.aiTokensTotal,
      aiCostUsdSum: analyticsDailyMetrics.aiCostUsdSum,
      csatSum: analyticsDailyMetrics.csatSum,
      csatCount: analyticsDailyMetrics.csatCount,
      wsPlanTier: workspaces.planTier
    })
    .from(analyticsDailyMetrics)
    .innerJoin(workspaces, eq(analyticsDailyMetrics.workspaceId, workspaces.id))
    .where(
      and(
        eq(analyticsDailyMetrics.channel, 'all'),
        gte(analyticsDailyMetrics.bucketDay, from),
        lte(analyticsDailyMetrics.bucketDay, to)
      )
    )

  const filtered =
    planTier && planTier !== 'all' ? rows.filter((r) => r.wsPlanTier === planTier) : rows
  return aggregateSeries(
    filtered.map((r) => ({ ...r, bucket: r.bucketDay })),
    from,
    to,
    'day'
  )
}

function aggregateSeries(
  rows: Array<{
    bucket: Date
    conversationsOpened: number
    conversationsResolved: number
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
  }>,
  from: Date,
  to: Date,
  granularity: 'hour' | 'day'
): AdminAnalyticsOverviewDto {
  let conversationsOpened = 0
  let conversationsResolved = 0
  let aiDeflected = 0
  let humanEscalated = 0
  let frtSum = 0
  let frtCount = 0
  let resSum = 0
  let resCount = 0
  let slaMet = 0
  let slaBreach = 0
  let aiTokensTotal = 0
  let aiCostUsd = 0
  let csatSum = 0
  let csatCount = 0

  const byBucket = new Map<
    string,
    {
      bucketStart: string
      conversationsOpened: number
      conversationsResolved: number
      aiDeflected: number
      aiCostUsd: number
    }
  >()

  for (const row of rows) {
    conversationsOpened += row.conversationsOpened
    conversationsResolved += row.conversationsResolved
    aiDeflected += row.aiDeflected
    humanEscalated += row.humanEscalated
    frtSum += row.frtSumMs
    frtCount += row.frtCount
    resSum += row.resSumMs
    resCount += row.resCount
    slaMet += row.slaMetCount
    slaBreach += row.slaBreachCount
    aiTokensTotal += row.aiTokensTotal
    aiCostUsd += row.aiCostUsdSum
    csatSum += row.csatSum
    csatCount += row.csatCount

    const key = row.bucket.toISOString()
    const current = byBucket.get(key) ?? {
      bucketStart: key,
      conversationsOpened: 0,
      conversationsResolved: 0,
      aiDeflected: 0,
      aiCostUsd: 0
    }
    current.conversationsOpened += row.conversationsOpened
    current.conversationsResolved += row.conversationsResolved
    current.aiDeflected += row.aiDeflected
    current.aiCostUsd += row.aiCostUsdSum
    byBucket.set(key, current)
  }

  const slaTotal = slaMet + slaBreach
  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    granularity,
    totals: {
      conversationsOpened,
      conversationsResolved,
      aiDeflected,
      humanEscalated,
      aiDeflectionPercent:
        conversationsResolved > 0
          ? Math.round((aiDeflected / conversationsResolved) * 1000) / 10
          : null,
      avgFirstResponseMs: frtCount > 0 ? Math.round(frtSum / frtCount) : null,
      avgResolutionMs: resCount > 0 ? Math.round(resSum / resCount) : null,
      slaPercent: slaTotal > 0 ? Math.round((slaMet / slaTotal) * 1000) / 10 : null,
      csatAverage: csatCount > 0 ? Math.round((csatSum / csatCount) * 100) / 100 : null,
      csatCount,
      aiTokensTotal,
      aiCostUsd: Number(aiCostUsd.toFixed(6))
    },
    series: Array.from(byBucket.values()).sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
  }
}

export async function getAdminAiEconomics({
  dbClients,
  days
}: {
  dbClients: DbClients
  days: number
}): Promise<AdminAiEconomicsDto> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const [totalsRows, byModelRows, byTierRows, topWorkspaceRows] = await Promise.all([
    dbClients.adminDb
      .select({
        totalRequests: sql<number>`count(*)::int`,
        managedSpendUsd: sql<number>`COALESCE(SUM(CASE WHEN ${aiUsageLedger.billingSource} = 'managed' THEN ${aiUsageLedger.estimatedCostUsd} ELSE 0 END), 0)::float8`,
        byokSpendUsd: sql<number>`COALESCE(SUM(CASE WHEN ${aiUsageLedger.billingSource} = 'byok' THEN ${aiUsageLedger.estimatedCostUsd} ELSE 0 END), 0)::float8`,
        inputTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens}), 0)::int`,
        outputTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.outputTokens}), 0)::int`,
        cachedTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.cachedTokens}), 0)::int`,
        fallbackCount: sql<number>`COALESCE(SUM(CASE WHEN ${aiUsageLedger.fallbackUsed} THEN 1 ELSE 0 END), 0)::int`,
        p50: sql<
          number | null
        >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${aiUsageLedger.latencyMs})::int`,
        p95: sql<
          number | null
        >`percentile_cont(0.95) WITHIN GROUP (ORDER BY ${aiUsageLedger.latencyMs})::int`,
        p99: sql<
          number | null
        >`percentile_cont(0.99) WITHIN GROUP (ORDER BY ${aiUsageLedger.latencyMs})::int`
      })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, since)),
    dbClients.adminDb
      .select({
        provider: aiUsageLedger.provider,
        model: aiUsageLedger.model,
        requests: sql<number>`count(*)::int`,
        inputTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens}), 0)::int`,
        outputTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.outputTokens}), 0)::int`,
        cachedTokens: sql<number>`COALESCE(SUM(${aiUsageLedger.cachedTokens}), 0)::int`,
        costUsd: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`,
        avgLatencyMs: sql<number>`COALESCE(AVG(${aiUsageLedger.latencyMs}), 0)::int`
      })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, since))
      .groupBy(aiUsageLedger.provider, aiUsageLedger.model)
      .orderBy(sql`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0) DESC`)
      .limit(50),
    dbClients.adminDb
      .select({
        tier: aiUsageLedger.tier,
        requests: sql<number>`count(*)::int`,
        tokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens} + ${aiUsageLedger.outputTokens}), 0)::int`,
        costUsd: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`
      })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, since))
      .groupBy(aiUsageLedger.tier),
    dbClients.adminDb
      .select({
        workspaceId: workspaces.id,
        slug: workspaces.slug,
        name: workspaces.name,
        planTier: workspaces.planTier,
        requests: sql<number>`count(*)::int`,
        tokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens} + ${aiUsageLedger.outputTokens}), 0)::int`,
        costUsd: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`
      })
      .from(aiUsageLedger)
      .innerJoin(workspaces, eq(aiUsageLedger.workspaceId, workspaces.id))
      .where(gte(aiUsageLedger.createdAt, since))
      .groupBy(workspaces.id, workspaces.slug, workspaces.name, workspaces.planTier)
      .orderBy(sql`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0) DESC`)
      .limit(20)
  ])

  const t = totalsRows[0]
  const totalRequests = Number(t?.totalRequests ?? 0)
  const inputTokens = Number(t?.inputTokens ?? 0)
  const outputTokens = Number(t?.outputTokens ?? 0)
  const cachedTokens = Number(t?.cachedTokens ?? 0)
  const fallbackCount = Number(t?.fallbackCount ?? 0)

  return {
    days,
    totals: {
      totalRequests,
      managedSpendUsd: Number(t?.managedSpendUsd ?? 0),
      byokSpendUsd: Number(t?.byokSpendUsd ?? 0),
      totalTokens: inputTokens + outputTokens,
      cachedTokens,
      cacheHitPercent: inputTokens > 0 ? Math.round((cachedTokens / inputTokens) * 1000) / 10 : 0,
      fallbackPercent:
        totalRequests > 0 ? Math.round((fallbackCount / totalRequests) * 1000) / 10 : 0,
      p50LatencyMs: t?.p50 ?? null,
      p95LatencyMs: t?.p95 ?? null,
      p99LatencyMs: t?.p99 ?? null
    },
    byModel: byModelRows.map((row) => ({
      provider: row.provider,
      model: row.model,
      requests: Number(row.requests),
      inputTokens: Number(row.inputTokens),
      outputTokens: Number(row.outputTokens),
      cachedTokens: Number(row.cachedTokens),
      costUsd: Number(row.costUsd),
      avgLatencyMs: Number(row.avgLatencyMs)
    })),
    byTier: byTierRows.map((row) => ({
      tier: row.tier,
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      costUsd: Number(row.costUsd)
    })),
    topWorkspaces: topWorkspaceRows.map((row) => ({
      workspaceId: toPublicId('workspace', row.workspaceId),
      slug: row.slug,
      name: row.name,
      planTier: row.planTier,
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      costUsd: Number(row.costUsd)
    }))
  }
}
