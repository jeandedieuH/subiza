import {
  analyticsDailyMetrics,
  analyticsDimensionDaily,
  analyticsDimensionHourly,
  analyticsHourlyMetrics,
  analyticsRollupState,
  and,
  conversations,
  csatRatings,
  type DbClients,
  eq,
  inArray,
  or,
  sql,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { calculateBusinessDurationMs } from '@subiza/workflows'

type DimensionType = 'agent' | 'team' | 'channel' | 'label' | 'ai_assistant' | 'sla_policy'

interface DimAccumulator {
  bucketAt: Date
  dimensionType: DimensionType
  dimensionKey: string
  conversationsOpened: number
  conversationsResolved: number
  reopenedCount: number
  frtCalSumMs: number
  frtBizSumMs: number
  frtCount: number
  resCalSumMs: number
  resBizSumMs: number
  resCount: number
  slaMetCount: number
  slaBreachCount: number
  aiResolvedCount: number
  aiHandedOffCount: number
  csatSum: number
  csatCount: number
}

function truncateBucket(date: Date, unit: 'hour' | 'day'): Date {
  const copy = new Date(date.getTime())
  if (unit === 'hour') {
    copy.setUTCMinutes(0, 0, 0)
  } else {
    copy.setUTCHours(0, 0, 0, 0)
  }
  return copy
}

function upsertDimBucket(
  map: Map<string, DimAccumulator>,
  bucketAt: Date,
  dimensionType: DimensionType,
  dimensionKey: string
): DimAccumulator {
  const key = `${bucketAt.toISOString()}|${dimensionType}|${dimensionKey}`
  let entry = map.get(key)
  if (!entry) {
    entry = {
      bucketAt,
      dimensionType,
      dimensionKey,
      conversationsOpened: 0,
      conversationsResolved: 0,
      reopenedCount: 0,
      frtCalSumMs: 0,
      frtBizSumMs: 0,
      frtCount: 0,
      resCalSumMs: 0,
      resBizSumMs: 0,
      resCount: 0,
      slaMetCount: 0,
      slaBreachCount: 0,
      aiResolvedCount: 0,
      aiHandedOffCount: 0,
      csatSum: 0,
      csatCount: 0
    }
    map.set(key, entry)
  }
  return entry
}

/**
 * Recomputes both channel-level and 6-dimension hourly/daily rollup buckets
 * affected since the durable watermark; writes are serialized and idempotent.
 */
export async function rollupWorkspaceAnalytics({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('subiza.analytics.rollup'), hashtext(${workspaceId}::text))`
    )
    await tx.execute(sql`set local enable_nestloop = off`)

    const [state] = await tx
      .select()
      .from(analyticsRollupState)
      .where(eq(analyticsRollupState.workspaceId, workspaceId))
      .limit(1)
    const since = state?.lastSourceAt ?? new Date(0)
    const now = new Date()

    // 1. Existing channel-level hourly/daily rollups (backwards compatible)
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

    // 2. Dimensional rollups (agent, team, channel, label, ai_assistant, sla_policy)
    // Determine affected bucket ranges across updated/created conversations & csat ratings, then
    // recompute affected buckets cleanly so reopens/reassignments stay idempotent.
    const [wsRow] = await tx
      .select({ businessHoursJson: workspaces.businessHoursJson })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    const businessHours = wsRow?.businessHoursJson ?? null

    const touchedConvs = await tx
      .select({
        id: conversations.id,
        channel: conversations.channel,
        assigneeId: conversations.assigneeId,
        teamId: conversations.teamId,
        slaPolicyId: conversations.slaPolicyId,
        tagsText: conversations.tagsText,
        reopenedCount: conversations.reopenedCount,
        aiHandoffReason: conversations.aiHandoffReason,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
        firstRespondedAt: conversations.firstRespondedAt,
        resolvedAt: conversations.resolvedAt,
        resolutionDueAt: conversations.resolutionDueAt
      })
      .from(conversations)
      .where(
        sql`${conversations.workspaceId} = ${workspaceId} AND (
          ${conversations.createdAt} >= ${since}
          OR ${conversations.updatedAt} >= ${since}
          OR ${conversations.firstRespondedAt} >= ${since}
          OR ${conversations.resolvedAt} >= ${since}
        )`
      )

    const touchedCsat = await tx
      .select({
        conversationId: csatRatings.conversationId,
        score: csatRatings.score,
        channel: csatRatings.channel,
        submittedAt: csatRatings.submittedAt
      })
      .from(csatRatings)
      .where(
        sql`${csatRatings.workspaceId} = ${workspaceId} AND ${csatRatings.submittedAt} >= ${since}`
      )

    if (touchedConvs.length > 0 || touchedCsat.length > 0) {
      const affectedHourlyBuckets = new Set<number>()
      const affectedDailyBuckets = new Set<number>()
      for (const c of touchedConvs) {
        for (const ts of [c.createdAt, c.firstRespondedAt, c.resolvedAt]) {
          if (!ts) continue
          affectedHourlyBuckets.add(truncateBucket(ts, 'hour').getTime())
          affectedDailyBuckets.add(truncateBucket(ts, 'day').getTime())
        }
      }
      for (const r of touchedCsat) {
        affectedHourlyBuckets.add(truncateBucket(r.submittedAt, 'hour').getTime())
        affectedDailyBuckets.add(truncateBucket(r.submittedAt, 'day').getTime())
      }

      const convIdsToInspect = Array.from(
        new Set([...touchedConvs.map((c) => c.id), ...touchedCsat.map((r) => r.conversationId)])
      )

      // Load all conversations falling in affected buckets so partial bucket recomputation is exact
      const minAffectedHour =
        affectedHourlyBuckets.size > 0 ? new Date(Math.min(...affectedHourlyBuckets)) : since
      const bucketConvs = await tx
        .select({
          id: conversations.id,
          channel: conversations.channel,
          assigneeId: conversations.assigneeId,
          teamId: conversations.teamId,
          slaPolicyId: conversations.slaPolicyId,
          tagsText: conversations.tagsText,
          reopenedCount: conversations.reopenedCount,
          aiHandoffReason: conversations.aiHandoffReason,
          createdAt: conversations.createdAt,
          firstRespondedAt: conversations.firstRespondedAt,
          resolvedAt: conversations.resolvedAt,
          resolutionDueAt: conversations.resolutionDueAt
        })
        .from(conversations)
        .where(
          sql`${conversations.workspaceId} = ${workspaceId} AND (
            ${conversations.createdAt} >= ${minAffectedHour}
            OR ${conversations.firstRespondedAt} >= ${minAffectedHour}
            OR ${conversations.resolvedAt} >= ${minAffectedHour}
          )`
        )

      const allConvMap = new Map<string, (typeof bucketConvs)[number]>()
      for (const c of bucketConvs) allConvMap.set(c.id, c)
      for (const id of convIdsToInspect) {
        if (!allConvMap.has(id)) {
          const found = touchedConvs.find((t) => t.id === id)
          if (found) allConvMap.set(id, found)
        }
      }

      const allConvIds = Array.from(allConvMap.keys())
      const aiEventFlags = new Map<
        string,
        {
          hasAi: boolean
          hasHumanMessage: boolean
          hasAiEscalation: boolean
          assistantKey: string | null
        }
      >()

      if (allConvIds.length > 0) {
        // Chunk `inArray` queries to stay safely under Postgres parameter/ROW limits on large workspaces
        for (let i = 0; i < allConvIds.length; i += 1000) {
          const chunkIds = allConvIds.slice(i, i + 1000)
          const aiRows = await tx
            .select({
              conversationId: timelineEvents.conversationId,
              actorType: timelineEvents.actorType,
              actorId: timelineEvents.actorId,
              actorName: timelineEvents.actorName,
              eventType: timelineEvents.eventType,
              channelMetaJson: timelineEvents.channelMetaJson
            })
            .from(timelineEvents)
            .where(
              and(
                eq(timelineEvents.workspaceId, workspaceId),
                inArray(timelineEvents.conversationId, chunkIds),
                or(eq(timelineEvents.actorType, 'ai_agent'), eq(timelineEvents.actorType, 'agent'))
              )
            )

          for (const ev of aiRows) {
            let flags = aiEventFlags.get(ev.conversationId)
            if (!flags) {
              flags = {
                hasAi: false,
                hasHumanMessage: false,
                hasAiEscalation: false,
                assistantKey: null
              }
              aiEventFlags.set(ev.conversationId, flags)
            }
            if (ev.actorType === 'ai_agent') {
              flags.hasAi = true
              if (!flags.assistantKey) {
                flags.assistantKey = ev.actorId ?? ev.actorName ?? 'default'
              }
            }
            if (ev.actorType === 'agent' && ev.eventType === 'message') {
              flags.hasHumanMessage = true
            }
            if (ev.channelMetaJson?.aiEscalated === true) {
              flags.hasAiEscalation = true
            }
          }
        }
      }

      const bucketCsats = await tx
        .select({
          conversationId: csatRatings.conversationId,
          score: csatRatings.score,
          channel: csatRatings.channel,
          submittedAt: csatRatings.submittedAt
        })
        .from(csatRatings)
        .where(andOrGteCsat(workspaceId, minAffectedHour))

      for (const [unit, targetTable, affectedSet] of [
        ['hour', analyticsDimensionHourly, affectedHourlyBuckets] as const,
        ['day', analyticsDimensionDaily, affectedDailyBuckets] as const
      ]) {
        if (affectedSet.size === 0) continue
        const map = new Map<string, DimAccumulator>()

        const dimensionsForConv = (
          c: (typeof bucketConvs)[number],
          flags:
            | {
                hasAi: boolean
                hasHumanMessage: boolean
                hasAiEscalation: boolean
                assistantKey: string | null
              }
            | undefined
        ): Array<[DimensionType, string]> => {
          const dims: Array<[DimensionType, string]> = [['channel', c.channel]]
          dims.push(['agent', c.assigneeId ?? 'unassigned'])
          if (c.teamId) dims.push(['team', c.teamId])
          if (c.slaPolicyId) dims.push(['sla_policy', c.slaPolicyId])
          if (Array.isArray(c.tagsText)) {
            for (const tag of c.tagsText) {
              if (tag) dims.push(['label', tag])
            }
          }
          if (flags?.hasAi && flags.assistantKey) {
            dims.push(['ai_assistant', flags.assistantKey])
          }
          return dims
        }

        for (const c of allConvMap.values()) {
          const flags = aiEventFlags.get(c.id)
          const dims = dimensionsForConv(c, flags)

          const createdBucket = truncateBucket(c.createdAt, unit)
          if (affectedSet.has(createdBucket.getTime())) {
            for (const [dimType, dimKey] of dims) {
              const acc = upsertDimBucket(map, createdBucket, dimType, dimKey)
              acc.conversationsOpened += 1
              acc.reopenedCount += c.reopenedCount ?? 0
            }
          }

          if (c.firstRespondedAt) {
            const frtBucket = truncateBucket(c.firstRespondedAt, unit)
            if (affectedSet.has(frtBucket.getTime())) {
              const calMs = Math.max(0, c.firstRespondedAt.getTime() - c.createdAt.getTime())
              const bizMs = calculateBusinessDurationMs(
                c.createdAt,
                c.firstRespondedAt,
                businessHours
              )
              for (const [dimType, dimKey] of dims) {
                const acc = upsertDimBucket(map, frtBucket, dimType, dimKey)
                acc.frtCalSumMs += calMs
                acc.frtBizSumMs += bizMs
                acc.frtCount += 1
              }
            }
          }

          if (c.resolvedAt) {
            const resBucket = truncateBucket(c.resolvedAt, unit)
            if (affectedSet.has(resBucket.getTime())) {
              const calMs = Math.max(0, c.resolvedAt.getTime() - c.createdAt.getTime())
              const bizMs = calculateBusinessDurationMs(c.createdAt, c.resolvedAt, businessHours)
              const aiResolved =
                Boolean(flags?.hasAi) && !flags?.hasHumanMessage && !flags?.hasAiEscalation
              const aiHandedOff =
                Boolean(flags?.hasAiEscalation) ||
                (Boolean(flags?.hasAi) && Boolean(flags?.hasHumanMessage))
              const slaMet = Boolean(c.resolutionDueAt && c.resolvedAt <= c.resolutionDueAt)
              const slaBreach = Boolean(c.resolutionDueAt && c.resolvedAt > c.resolutionDueAt)

              for (const [dimType, dimKey] of dims) {
                const acc = upsertDimBucket(map, resBucket, dimType, dimKey)
                acc.conversationsResolved += 1
                acc.resCalSumMs += calMs
                acc.resBizSumMs += bizMs
                acc.resCount += 1
                if (slaMet) acc.slaMetCount += 1
                if (slaBreach) acc.slaBreachCount += 1
                if (aiResolved) acc.aiResolvedCount += 1
                if (aiHandedOff) acc.aiHandedOffCount += 1
              }
            }
          }
        }

        for (const r of bucketCsats) {
          const csatBucket = truncateBucket(r.submittedAt, unit)
          if (!affectedSet.has(csatBucket.getTime())) continue
          const conv = allConvMap.get(r.conversationId)
          const dims: Array<[DimensionType, string]> = conv
            ? dimensionsForConv(conv, aiEventFlags.get(conv.id))
            : [['channel', r.channel]]
          for (const [dimType, dimKey] of dims) {
            const acc = upsertDimBucket(map, csatBucket, dimType, dimKey)
            acc.csatSum += r.score
            acc.csatCount += 1
          }
        }

        const bucketDates = Array.from(affectedSet).map((ms) => new Date(ms))
        for (let i = 0; i < bucketDates.length; i += 1000) {
          await tx
            .delete(targetTable)
            .where(
              and(
                eq(targetTable.workspaceId, workspaceId),
                inArray(targetTable.bucketAt, bucketDates.slice(i, i + 1000))
              )
            )
        }

        const rowsToInsert = Array.from(map.values()).map((entry) => ({
          id: generateUuidV7(),
          workspaceId,
          bucketAt: entry.bucketAt,
          dimensionType: entry.dimensionType,
          dimensionKey: entry.dimensionKey,
          conversationsOpened: entry.conversationsOpened,
          conversationsResolved: entry.conversationsResolved,
          reopenedCount: entry.reopenedCount,
          frtCalSumMs: entry.frtCalSumMs,
          frtBizSumMs: entry.frtBizSumMs,
          frtCount: entry.frtCount,
          resCalSumMs: entry.resCalSumMs,
          resBizSumMs: entry.resBizSumMs,
          resCount: entry.resCount,
          slaMetCount: entry.slaMetCount,
          slaBreachCount: entry.slaBreachCount,
          aiResolvedCount: entry.aiResolvedCount,
          aiHandedOffCount: entry.aiHandedOffCount,
          csatSum: entry.csatSum,
          csatCount: entry.csatCount,
          updatedAt: now
        }))

        if (rowsToInsert.length > 0) {
          // Insert in chunks to avoid Postgres parameter limits on large workspaces
          for (let i = 0; i < rowsToInsert.length; i += 250) {
            await tx.insert(targetTable).values(rowsToInsert.slice(i, i + 250))
          }
        }
      }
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

function andOrGteCsat(workspaceId: string, minDate: Date) {
  return sql`${csatRatings.workspaceId} = ${workspaceId} AND ${csatRatings.submittedAt} >= ${minDate}`
}
