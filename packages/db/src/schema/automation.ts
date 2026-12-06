import {
  type BusinessHoursConfig,
  generateUuidV7,
  type LiveCardRemotePayload,
  type SavedViewFilters,
  type SlaTargetsByPriority,
  type WorkflowActionResult,
  type WorkflowDefinition
} from '@subiza/shared'
import {
  boolean,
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
import { conversations, timelineEvents } from './conversations'
import { workspaces } from './tenancy'

export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopesJson: jsonb('scopes_json').$type<string[]>().notNull().default([]),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('api_keys_workspace_idx').on(table.workspaceId),
    index('api_keys_key_hash_idx').on(table.keyHash)
  ]
)

export const webhookEndpoints = pgTable(
  'webhook_endpoints',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    eventsText: text('events_text').array().notNull().default([]),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    failureCount: integer('failure_count').notNull().default(0),
    lastDeliveryAt: timestamp('last_delivery_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('webhook_endpoints_workspace_enabled_idx').on(table.workspaceId, table.enabled)]
)

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id').notNull(),
    eventType: text('event_type').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastStatusCode: integer('last_status_code'),
    lastError: text('last_error'),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('webhook_deliveries_workspace_status_idx').on(table.workspaceId, table.status),
    index('webhook_deliveries_workspace_endpoint_idx').on(table.workspaceId, table.endpointId),
    uniqueIndex('webhook_deliveries_endpoint_event_uidx').on(table.endpointId, table.eventId)
  ]
)

export const liveCardEndpoints = pgTable(
  'live_card_endpoints',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    webhookUrl: text('webhook_url').notNull(),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    cacheTtlSeconds: integer('cache_ttl_seconds').notNull().default(60),
    timeoutMs: integer('timeout_ms').notNull().default(3000),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('live_card_endpoints_workspace_enabled_idx').on(table.workspaceId, table.enabled)
  ]
)

export const liveCardCache = pgTable(
  'live_card_cache',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => liveCardEndpoints.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    payloadJson: jsonb('payload_json').$type<LiveCardRemotePayload>().notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    staleAt: timestamp('stale_at', { withTimezone: true }).notNull(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('live_card_cache_endpoint_conversation_uidx').on(
      table.endpointId,
      table.conversationId
    ),
    index('live_card_cache_workspace_conversation_idx').on(table.workspaceId, table.conversationId)
  ]
)

export const workflowDefinitions = pgTable(
  'workflows',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    triggerType: text('trigger_type').notNull(),
    yamlSource: text('yaml_source').notNull(),
    definitionJson: jsonb('definition_json').$type<WorkflowDefinition>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('workflows_workspace_trigger_enabled_idx').on(
      table.workspaceId,
      table.triggerType,
      table.enabled
    )
  ]
)

export const workflowRuns = pgTable(
  'workflow_runs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflowDefinitions.id, { onDelete: 'cascade' }),
    triggerType: text('trigger_type').notNull(),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null'
    }),
    timelineEventId: uuid('timeline_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    status: text('status').notNull().default('running'),
    actionResultsJson: jsonb('action_results_json')
      .$type<WorkflowActionResult[]>()
      .notNull()
      .default([]),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true })
  },
  (table) => [
    index('workflow_runs_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('workflow_runs_workspace_conversation_idx').on(table.workspaceId, table.conversationId)
  ]
)

export const slaPolicies = pgTable(
  'sla_policies',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    conditionsJson: jsonb('conditions_json').$type<unknown>(),
    targetsByPriorityJson: jsonb('targets_by_priority_json')
      .$type<SlaTargetsByPriority>()
      .notNull(),
    businessHoursJson: jsonb('business_hours_json').$type<BusinessHoursConfig>().notNull(),
    warningThreshold: integer('warning_threshold').notNull().default(80),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('sla_policies_workspace_enabled_idx').on(table.workspaceId, table.enabled)]
)

export const macros = pgTable(
  'macros',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    title: text('title').notNull(),
    shortcut: text('shortcut'),
    bodyMarkdown: text('body_markdown').notNull().default(''),
    actionsJson: jsonb('actions_json').$type<unknown[]>().notNull().default([]),
    visibility: text('visibility').notNull().default('workspace'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('macros_workspace_visibility_idx').on(table.workspaceId, table.visibility),
    uniqueIndex('macros_workspace_shortcut_uidx').on(table.workspaceId, table.shortcut)
  ]
)

export const externalThreadLinks = pgTable(
  'external_thread_links',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    externalUrl: text('external_url'),
    status: text('status'),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('external_thread_links_workspace_provider_external_uidx').on(
      table.workspaceId,
      table.provider,
      table.externalId
    ),
    index('external_thread_links_workspace_conversation_idx').on(
      table.workspaceId,
      table.conversationId
    )
  ]
)

export const assignmentPolicies = pgTable(
  'assignment_policies',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id'),
    distributionMode: text('distribution_mode').notNull().default('round_robin'),
    queuePriority: text('queue_priority').notNull().default('earliest_created'),
    respectPresence: boolean('respect_presence').notNull().default(true),
    respectCapacity: boolean('respect_capacity').notNull().default(true),
    fairAssignWindowMinutes: integer('fair_assign_window_minutes'),
    fairAssignCap: integer('fair_assign_cap'),
    lastAssignedUserId: uuid('last_assigned_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('assignment_policies_workspace_target_enabled_idx').on(
      table.workspaceId,
      table.targetType,
      table.targetId,
      table.enabled
    )
  ]
)

export const workspaceLabels = pgTable(
  'workspace_labels',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    colorHex: text('color_hex').notNull().default('#6366f1'),
    showInSidebar: boolean('show_in_sidebar').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [uniqueIndex('workspace_labels_workspace_slug_uidx').on(table.workspaceId, table.slug)]
)

export const savedViews = pgTable(
  'saved_views',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    visibility: text('visibility').notNull().default('personal'),
    name: text('name').notNull(),
    filtersJson: jsonb('filters_json').$type<SavedViewFilters>().notNull().default({}),
    sortBy: text('sort_by').notNull().default('last_event_at'),
    sortDir: text('sort_dir').notNull().default('desc'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('saved_views_workspace_visibility_owner_idx').on(
      table.workspaceId,
      table.visibility,
      table.ownerUserId
    )
  ]
)
