import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  contacts,
  createDbClients,
  type DbClients,
  eq,
  sql,
  withWorkspace,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { rollupWorkspaceAnalytics } from '../../modules/analytics'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('M6 analytics rollups (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const contactId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `eng-analytics-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M6 analytics test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(contacts).values({ id: contactId, workspaceId })
      // 5k conversations x 20 public messages = exactly 100k synthetic timeline events.
      await tx.execute(sql`
        insert into conversations (id, workspace_id, contact_id, channel, status, priority, tags_text, metadata_json, created_at, first_responded_at, resolved_at, resolution_due_at, updated_at)
        select uuidv7(), ${workspaceId}, ${contactId}, 'widget', 'resolved', 'normal', '{}'::text[], '{}'::jsonb,
          timestamptz '2025-01-01 00:00:00+00' + (g.i % 720) * interval '1 hour',
          timestamptz '2025-01-01 00:05:00+00' + (g.i % 720) * interval '1 hour',
          timestamptz '2025-01-01 00:30:00+00' + (g.i % 720) * interval '1 hour',
          timestamptz '2025-01-01 02:00:00+00' + (g.i % 720) * interval '1 hour',
          now()
        from generate_series(1, 5000) g(i)
      `)
      await tx.execute(sql`
        insert into timeline_events (id, workspace_id, conversation_id, seq_num, actor_type, event_type, visibility, body_markdown, attachments_json, channel_meta_json, created_at)
        select uuidv7(), c.workspace_id, c.id, row_number() over (), 'contact', 'message', 'public', 'synthetic', '[]'::jsonb, '{}'::jsonb, c.created_at
        from conversations c cross join generate_series(1, 20) dup(i)
        where c.workspace_id=${workspaceId}
      `)
      // Bulk-loaded tables have no planner statistics until autovacuum catches up. The rollup
      // is specifically exercising the steady-state indexed path, so analyze the synthetic set.
      await tx.execute(sql`analyze conversations`)
      await tx.execute(sql`analyze timeline_events`)
    })
  }, 120_000)

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  }, 120_000)

  test('builds idempotent hourly and daily rollups over 100k events', async () => {
    await rollupWorkspaceAnalytics({ dbClients: clients, workspaceId })
    const first = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const result = await tx.execute(sql`
        select coalesce(sum(conversations_opened),0)::int opened, coalesce(sum(conversations_resolved),0)::int resolved, count(*)::int buckets
        from analytics_hourly_metrics where workspace_id=${workspaceId}
      `)
      return result.rows[0] as { opened: number; resolved: number; buckets: number }
    })
    expect(first.opened).toBe(5000)
    expect(first.resolved).toBe(5000)
    expect(first.buckets).toBeGreaterThan(100)

    // Recomputing complete affected bucket values is idempotent rather than additive.
    await rollupWorkspaceAnalytics({ dbClients: clients, workspaceId })
    const second = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const result = await tx.execute(sql`
        select coalesce(sum(conversations_opened),0)::int opened from analytics_hourly_metrics where workspace_id=${workspaceId}
      `)
      return result.rows[0] as { opened: number }
    })
    expect(second.opened).toBe(5000)
  }, 120_000)

  test('serves indexed dashboard aggregation in under 30ms over the synthetic dataset', async () => {
    await rollupWorkspaceAnalytics({ dbClients: clients, workspaceId })
    const durations: number[] = []
    for (let i = 0; i < 7; i += 1) {
      const started = performance.now()
      await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
        await tx.execute(sql`
          select bucket_day, sum(conversations_opened), sum(conversations_resolved), sum(frt_sum_ms), sum(frt_count)
          from analytics_daily_metrics
          where workspace_id=${workspaceId}
            and bucket_day >= timestamptz '2025-01-01 00:00:00+00'
            and bucket_day <= timestamptz '2025-02-01 00:00:00+00'
          group by bucket_day order by bucket_day
        `)
      })
      durations.push(performance.now() - started)
    }
    durations.sort((a, b) => a - b)
    const median = durations[Math.floor(durations.length / 2)] ?? Infinity
    console.log(`analytics dashboard median query time: ${median.toFixed(2)}ms`)
    expect(median).toBeLessThan(30)
  }, 120_000)
})
