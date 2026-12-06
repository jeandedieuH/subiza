import {
  analyticsDailyMetrics,
  analyticsHourlyMetrics,
  analyticsRollupState,
  and,
  asc,
  type DbClients,
  eq,
  gte,
  lte,
  sql,
  withWorkspace
} from '@subiza/db'
import {
  analyticsDashboardQuerySchema,
  analyticsDashboardResponseSchema,
  flexibleIdSchema,
  toPublicId
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'

export const analyticsJobNames = {
  rollupWorkspace: 'analytics.rollup-workspace',
  rollupAll: 'analytics.rollup-all'
} as const

interface MetricTotals {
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
}

function emptyTotals(): MetricTotals {
  return {
    conversationsOpened: 0,
    conversationsResolved: 0,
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

/** Recomputes rollup buckets affected since the durable watermark; writes are idempotent. */
export async function rollupWorkspaceAnalytics({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    // Serialize rollups per workspace across API/worker replicas. pg-boss can legitimately
    // start the next minute's job while a large first rollup is still running; without this
    // advisory transaction lock those workers duplicate the same scan and then block each
    // other on the unique bucket upsert.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('subiza.analytics.rollup'), hashtext(${workspaceId}::text))`
    )
    // Rollups are bulk hash aggregations over a workspace slice. Parameterized generic plans can
    // otherwise choose thousands of nested-loop index probes into timeline_events; disable that
    // shape only inside this transaction rather than sprinkling planner hints through each CTE.
    await tx.execute(sql`set local enable_nestloop = off`)
    const [state] = await tx
      .select()
      .from(analyticsRollupState)
      .where(eq(analyticsRollupState.workspaceId, workspaceId))
      .limit(1)
    const since = state?.lastSourceAt ?? new Date(0)
    const now = new Date()

    // Each bucket is derived with grouped scans and then wholesale replaced. This keeps retries
    // idempotent while avoiding correlated per-bucket subqueries over large timeline tables.
    for (const [table, bucketExpr, bucketColumn, unit] of [
      [analyticsHourlyMetrics, sql`date_trunc('hour', x.ts)`, 'bucket_hour', 'hour'] as const,
      [analyticsDailyMetrics, sql`date_trunc('day', x.ts)`, 'bucket_day', 'day'] as const
    ]) {
      const unitSql = sql.raw(`'${unit}'`)
      const bucketColumnSql = sql.raw(bucketColumn)
      await tx.execute(sql`
        with affected as (
          select distinct ${bucketExpr} as bucket, x.channel from (
            select created_at ts, channel from conversations where workspace_id=${workspaceId} and created_at>=${since}
            union all select first_responded_at, channel from conversations where workspace_id=${workspaceId} and first_responded_at>=${since}
            union all select resolved_at, channel from conversations where workspace_id=${workspaceId} and resolved_at>=${since}
            union all select u.created_at, coalesce(c.channel,'api') from ai_usage_ledger u left join conversations c on c.id=u.conversation_id where u.workspace_id=${workspaceId} and u.created_at>=${since}
            union all select submitted_at, channel from csat_ratings where workspace_id=${workspaceId} and submitted_at>=${since}
          ) x where x.ts is not null
        ), opened as (
          select date_trunc(${unitSql}, c.created_at) bucket, c.channel, count(*) n
          from conversations c
          where c.workspace_id=${workspaceId} and c.created_at>=${since}
          group by 1, 2
        ), responses as (
          select date_trunc(${unitSql}, c.first_responded_at) bucket, c.channel,
            count(*) n,
            coalesce(sum(extract(epoch from (c.first_responded_at-c.created_at))*1000),0)::bigint sum_ms
          from conversations c
          where c.workspace_id=${workspaceId} and c.first_responded_at is not null and c.first_responded_at>=${since}
          group by 1, 2
        ), event_flags as (
          -- Pre-aggregate actor/escalation flags once per conversation. Correlated EXISTS
          -- clauses here caused PostgreSQL to re-scan timeline_events for every resolved row.
          select
            te.conversation_id,
            bool_or(te.actor_type='ai_agent') has_ai,
            bool_or(te.actor_type='agent' and te.event_type='message') has_human_message,
            bool_or(te.channel_meta_json->>'aiEscalated'='true') has_ai_escalation
          from timeline_events te
          join conversations c on c.workspace_id=te.workspace_id and c.id=te.conversation_id
          where te.workspace_id=${workspaceId}
            and c.workspace_id=${workspaceId}
            and c.resolved_at is not null
            and c.resolved_at>=${since}
          group by te.conversation_id
        ), resolved as (
          select date_trunc(${unitSql}, c.resolved_at) bucket, c.channel,
            count(*) n,
            count(*) filter (
              where coalesce(ef.has_ai,false)
                and not coalesce(ef.has_human_message,false)
                and not coalesce(ef.has_ai_escalation,false)
            ) ai_deflected,
            count(*) filter (
              where coalesce(ef.has_ai_escalation,false)
                or (coalesce(ef.has_ai,false) and coalesce(ef.has_human_message,false))
            ) human_escalated,
            coalesce(sum(extract(epoch from (c.resolved_at-c.created_at))*1000),0)::bigint sum_ms,
            count(*) filter (where c.resolution_due_at is not null and c.resolved_at<=c.resolution_due_at) sla_met,
            count(*) filter (where c.resolution_due_at is not null and c.resolved_at>c.resolution_due_at) sla_breach
          from conversations c
          left join event_flags ef on ef.conversation_id=c.id
          where c.workspace_id=${workspaceId} and c.resolved_at is not null and c.resolved_at>=${since}
          group by 1, 2
        ), ai_usage as (
          select date_trunc(${unitSql}, u.created_at) bucket, coalesce(c.channel,'api') channel,
            coalesce(sum(u.input_tokens+u.output_tokens+coalesce(u.cached_tokens,0)),0) tokens,
            coalesce(sum(u.estimated_cost_usd),0) cost
          from ai_usage_ledger u
          left join conversations c on c.id=u.conversation_id
          where u.workspace_id=${workspaceId} and u.created_at>=${since}
          group by 1, 2
        ), csat as (
          select date_trunc(${unitSql}, r.submitted_at) bucket, r.channel,
            coalesce(sum(r.score),0) score_sum,
            count(*) n
          from csat_ratings r
          where r.workspace_id=${workspaceId} and r.submitted_at>=${since}
          group by 1, 2
        )
        insert into ${table} (id, workspace_id, ${bucketColumnSql}, channel, conversations_opened, conversations_resolved, ai_deflected, human_escalated, frt_sum_ms, frt_count, res_sum_ms, res_count, sla_met_count, sla_breach_count, ai_tokens_total, ai_cost_usd_sum, csat_sum, csat_count, updated_at)
        select uuidv7(), ${workspaceId}, g.bucket, g.channel,
          coalesce(o.n,0), coalesce(r.n,0), coalesce(r.ai_deflected,0), coalesce(r.human_escalated,0),
          coalesce(f.sum_ms,0), coalesce(f.n,0), coalesce(r.sum_ms,0), coalesce(r.n,0),
          coalesce(r.sla_met,0), coalesce(r.sla_breach,0), coalesce(u.tokens,0), coalesce(u.cost,0),
          coalesce(cs.score_sum,0), coalesce(cs.n,0), now()
        from affected g
        left join opened o on o.bucket=g.bucket and o.channel=g.channel
        left join responses f on f.bucket=g.bucket and f.channel=g.channel
        left join resolved r on r.bucket=g.bucket and r.channel=g.channel
        left join ai_usage u on u.bucket=g.bucket and u.channel=g.channel
        left join csat cs on cs.bucket=g.bucket and cs.channel=g.channel
        on conflict (workspace_id, ${bucketColumnSql}, channel) do update set
          conversations_opened=excluded.conversations_opened,
          conversations_resolved=excluded.conversations_resolved,
          ai_deflected=excluded.ai_deflected,
          human_escalated=excluded.human_escalated,
          frt_sum_ms=excluded.frt_sum_ms,
          frt_count=excluded.frt_count,
          res_sum_ms=excluded.res_sum_ms,
          res_count=excluded.res_count,
          sla_met_count=excluded.sla_met_count,
          sla_breach_count=excluded.sla_breach_count,
          ai_tokens_total=excluded.ai_tokens_total,
          ai_cost_usd_sum=excluded.ai_cost_usd_sum,
          csat_sum=excluded.csat_sum,
          csat_count=excluded.csat_count,
          updated_at=now()
      `)
    }

    await tx
      .insert(analyticsRollupState)
      .values({ workspaceId, lastRunAt: now, lastSourceAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: analyticsRollupState.workspaceId,
        set: { lastRunAt: now, lastSourceAt: now, updatedAt: now }
      })
    return { workspaceId, rolledUpAt: now.toISOString() }
  })
}

async function dashboard({
  dbClients,
  workspaceId,
  userId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  query: z.infer<typeof analyticsDashboardQuerySchema>
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access)
    return { ok: false as const, statusCode: 403 as const, error: 'Workspace access required' }
  const to = query.to ? new Date(query.to) : new Date()
  const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000)
  const table = query.granularity === 'hour' ? analyticsHourlyMetrics : analyticsDailyMetrics
  const bucketCol =
    query.granularity === 'hour'
      ? analyticsHourlyMetrics.bucketHour
      : analyticsDailyMetrics.bucketDay
  const { rows, p50FirstResponseMs, p95FirstResponseMs } = await withWorkspace(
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
        p50FirstResponseMs: pctRow?.p50 != null ? Math.round(Number(pctRow.p50)) : null,
        p95FirstResponseMs: pctRow?.p95 != null ? Math.round(Number(pctRow.p95)) : null
      }
    }
  )
  const totals = emptyTotals()
  const series = rows.map((row) => {
    const source = row as typeof row & MetricTotals
    for (const key of Object.keys(totals) as Array<keyof MetricTotals>)
      totals[key] += Number(source[key] ?? 0)
    return {
      bucketStart:
        bucketCol === analyticsHourlyMetrics.bucketHour
          ? (row as typeof analyticsHourlyMetrics.$inferSelect).bucketHour.toISOString()
          : (row as typeof analyticsDailyMetrics.$inferSelect).bucketDay.toISOString(),
      channel: row.channel,
      ...formatMetricTotals(source)
    }
  })
  return {
    ok: true as const,
    data: {
      range: { from: from.toISOString(), to: to.toISOString(), granularity: query.granularity },
      totals: {
        ...formatMetricTotals(totals),
        p50FirstResponseMs,
        p95FirstResponseMs
      },
      series
    }
  }
}

export function createAnalyticsModule({
  dbClients,
  authPlugin
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
}) {
  const model = {
    params: z.object({ workspaceId: flexibleIdSchema('workspace') }),
    error: z.object({ error: z.string() }),
    response: analyticsDashboardResponseSchema
  }
  return new Elysia({
    name: 'module:analytics',
    prefix: '/api/v1/workspaces/:workspaceId/analytics'
  })
    .use(authPlugin)
    .get(
      '/dashboard',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsDashboardQuerySchema,
        response: { 200: model.response, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const result = await dashboard({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          query
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/rollup',
      {
        requireAuth: true,
        params: model.params,
        response: {
          200: z.object({ workspaceId: z.string(), rolledUpAt: z.string() }),
          401: model.error,
          403: model.error
        }
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })
        return rollupWorkspaceAnalytics({ dbClients, workspaceId: params.workspaceId })
      }
    )
    .get(
      '/health',
      {
        requireAuth: true,
        params: model.params,
        response: {
          200: z.object({ ok: z.boolean(), exampleWorkspaceId: z.string() }),
          401: model.error,
          403: model.error
        }
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'viewer'
        })
        if (!access) return status(403, { error: 'Workspace access required' })
        return {
          ok: true,
          exampleWorkspaceId: toPublicId('workspace', params.workspaceId)
        }
      }
    )
}
