import {
  type AiQuotaPolicy,
  type AiRoutingSlots,
  generateUuidV7,
  type PlatformAiModelCapabilities
} from '@subiza/shared'
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { users } from './auth'
import { workspaces } from './tenancy'

export const platformAiProviders = pgTable(
  'platform_ai_providers',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    provider: text('provider').notNull().unique(),
    displayName: text('display_name').notNull(),
    credentialsEncrypted: text('credentials_encrypted'),
    baseUrl: text('base_url'),
    teamIdOrSlug: text('team_id_or_slug'),
    enabled: boolean('enabled').notNull().default(false),
    priority: integer('priority').notNull().default(100),
    healthStatus: text('health_status').notNull().default('unknown'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('platform_ai_providers_priority_idx').on(table.priority)]
)

export const platformAiModels = pgTable(
  'platform_ai_models',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    modelRef: text('model_ref').notNull().unique(),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    displayName: text('display_name').notNull(),
    kind: text('kind').notNull().default('chat'),
    dimensions: integer('dimensions'),
    inputCostPer1m: doublePrecision('input_cost_per_1m'),
    outputCostPer1m: doublePrecision('output_cost_per_1m'),
    cachedInputCostPer1m: doublePrecision('cached_input_cost_per_1m'),
    contextWindow: integer('context_window'),
    capabilitiesJson: jsonb('capabilities_json')
      .$type<PlatformAiModelCapabilities>()
      .notNull()
      .default({ structuredOutput: true, tools: true, caching: false, reasoning: false }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('platform_ai_models_kind_status_idx').on(table.kind, table.status),
    index('platform_ai_models_provider_idx').on(table.provider)
  ]
)

export const platformAiRoutingProfiles = pgTable(
  'platform_ai_routing_profiles',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    scope: text('scope').notNull(),
    scopeKey: text('scope_key').notNull(),
    slotsJson: jsonb('slots_json').$type<AiRoutingSlots>().notNull(),
    quotaJson: jsonb('quota_json').$type<AiQuotaPolicy>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('platform_ai_routing_profiles_scope_key_uidx').on(table.scope, table.scopeKey)
  ]
)

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull().default({}),
  updatedByUserId: uuid('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const platformAuditLogs = pgTable(
  'platform_audit_logs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    reason: text('reason'),
    beforeJson: jsonb('before_json').$type<unknown>(),
    afterJson: jsonb('after_json').$type<unknown>(),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('platform_audit_logs_created_idx').on(table.createdAt),
    index('platform_audit_logs_target_idx').on(table.targetType, table.targetId)
  ]
)

export const adminImpersonationSessions = pgTable(
  'admin_impersonation_sessions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    reason: text('reason').notNull(),
    readOnly: boolean('read_only').notNull().default(true),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('admin_impersonation_sessions_admin_idx').on(table.adminUserId, table.expiresAt),
    index('admin_impersonation_sessions_workspace_idx').on(table.workspaceId)
  ]
)
