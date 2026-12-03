import { generateUuidV7 } from '@subiza/shared'
import {
  bigint,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { workspaces } from './tenancy'

const metricColumns = {
  conversationsOpened: integer('conversations_opened').notNull().default(0),
  conversationsResolved: integer('conversations_resolved').notNull().default(0),
  aiDeflected: integer('ai_deflected').notNull().default(0),
  humanEscalated: integer('human_escalated').notNull().default(0),
  frtSumMs: bigint('frt_sum_ms', { mode: 'number' }).notNull().default(0),
  frtCount: integer('frt_count').notNull().default(0),
  resSumMs: bigint('res_sum_ms', { mode: 'number' }).notNull().default(0),
  resCount: integer('res_count').notNull().default(0),
  slaMetCount: integer('sla_met_count').notNull().default(0),
  slaBreachCount: integer('sla_breach_count').notNull().default(0),
  aiTokensTotal: integer('ai_tokens_total').notNull().default(0),
  aiCostUsdSum: doublePrecision('ai_cost_usd_sum').notNull().default(0),
  csatSum: integer('csat_sum').notNull().default(0),
  csatCount: integer('csat_count').notNull().default(0)
}

export const analyticsHourlyMetrics = pgTable(
  'analytics_hourly_metrics',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    bucketHour: timestamp('bucket_hour', { withTimezone: true }).notNull(),
    channel: text('channel').notNull().default('all'),
    ...metricColumns,
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('analytics_hourly_workspace_bucket_channel_uidx').on(
      table.workspaceId,
      table.bucketHour,
      table.channel
    ),
    index('analytics_hourly_workspace_bucket_idx').on(table.workspaceId, table.bucketHour)
  ]
)

export const analyticsDailyMetrics = pgTable(
  'analytics_daily_metrics',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    bucketDay: timestamp('bucket_day', { withTimezone: true }).notNull(),
    channel: text('channel').notNull().default('all'),
    ...metricColumns,
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('analytics_daily_workspace_bucket_channel_uidx').on(
      table.workspaceId,
      table.bucketDay,
      table.channel
    ),
    index('analytics_daily_workspace_bucket_idx').on(table.workspaceId, table.bucketDay)
  ]
)

export const analyticsRollupState = pgTable('analytics_rollup_state', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }).notNull().defaultNow(),
  lastSourceAt: timestamp('last_source_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})
