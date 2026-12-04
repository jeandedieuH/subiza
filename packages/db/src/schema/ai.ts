import { generateUuidV7 } from '@subiza/shared'
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid
} from 'drizzle-orm/pg-core'
import { users } from './auth'
import { conversations, timelineEvents } from './conversations'
import { workspaces } from './tenancy'

export const aiAgents = pgTable(
  'ai_agents',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default('Subiza AI'),
    autonomyMode: text('autonomy_mode').notNull().default('copilot_only'),
    routerModel: text('router_model').notNull(),
    agentModel: text('agent_model').notNull(),
    copilotModel: text('copilot_model').notNull(),
    confidenceThreshold: doublePrecision('confidence_threshold').notNull().default(0.75),
    systemPrompt: text('system_prompt').notNull().default(''),
    piiRedactionEnabled: boolean('pii_redaction_enabled').notNull().default(true),
    topicRulesJson: jsonb('topic_rules_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('ai_agents_workspace_idx').on(table.workspaceId)]
)

export const aiUsageLedger = pgTable(
  'ai_usage_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null'
    }),
    timelineEventId: uuid('timeline_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    tier: text('tier').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cachedTokens: integer('cached_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd'),
    latencyMs: integer('latency_ms').notNull().default(0),
    billingSource: text('billing_source').notNull().default('byok'),
    fallbackUsed: boolean('fallback_used').notNull().default(false),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_usage_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('ai_usage_workspace_conversation_idx').on(table.workspaceId, table.conversationId)
  ]
)

export const mcpServers = pgTable(
  'mcp_servers',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    transport: text('transport').notNull().default('streamable_http'),
    endpointUrl: text('endpoint_url').notNull(),
    authHeadersEncrypted: text('auth_headers_encrypted'),
    toolPoliciesJson: jsonb('tool_policies_json')
      .$type<Record<string, 'auto_allow' | 'require_approval' | 'disabled'>>()
      .notNull()
      .default({}),
    argGuardrailsJson: jsonb('arg_guardrails_json')
      .$type<Record<string, Record<string, unknown>>>()
      .notNull()
      .default({}),
    toolsCacheJson: jsonb('tools_cache_json').$type<unknown[]>().notNull().default([]),
    healthStatus: text('health_status').notNull().default('unknown'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('mcp_servers_workspace_idx').on(table.workspaceId)]
)

export const mcpToolApprovals = pgTable(
  'mcp_tool_approvals',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    serverId: uuid('server_id')
      .notNull()
      .references(() => mcpServers.id, { onDelete: 'cascade' }),
    requestEventId: uuid('request_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    resolutionEventId: uuid('resolution_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    toolName: text('tool_name').notNull(),
    argumentsJson: jsonb('arguments_json').$type<Record<string, unknown>>().notNull().default({}),
    approvedArgumentsJson: jsonb('approved_arguments_json').$type<Record<string, unknown>>(),
    status: text('status').notNull().default('pending'),
    resultJson: jsonb('result_json').$type<unknown>(),
    error: text('error'),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true })
  },
  (table) => [
    index('mcp_approvals_workspace_status_idx').on(table.workspaceId, table.status),
    index('mcp_approvals_workspace_conversation_idx').on(table.workspaceId, table.conversationId)
  ]
)
