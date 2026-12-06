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
import { channelConnections } from './channels'
import { conversations, timelineEvents } from './conversations'
import { kbArticles } from './knowledge'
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
    inactivityMode: text('inactivity_mode').notNull().default('wait'),
    inactivityMinutes: integer('inactivity_minutes').notNull().default(1440),
    closingMessageMarkdown: text('closing_message_markdown'),
    burstDebounceMs: integer('burst_debounce_ms').notNull().default(2500),
    memoryEnabled: boolean('memory_enabled').notNull().default(false),
    faqMiningEnabled: boolean('faq_mining_enabled').notNull().default(false),
    includeCitations: boolean('include_citations').notNull().default(true),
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

export const aiAgentChannelBindings = pgTable(
  'ai_agent_channel_bindings',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    aiAgentId: uuid('ai_agent_id')
      .notNull()
      .references(() => aiAgents.id, { onDelete: 'cascade' }),
    channelConnectionId: uuid('channel_connection_id').references(() => channelConnections.id, {
      onDelete: 'set null'
    }),
    channelType: text('channel_type'),
    audienceRulesJson: jsonb('audience_rules_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    scheduleJson: jsonb('schedule_json').$type<Record<string, unknown>>().notNull().default({}),
    priority: integer('priority').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_agent_channel_bindings_workspace_agent_idx').on(table.workspaceId, table.aiAgentId)
  ]
)

export const copilotThreads = pgTable(
  'copilot_threads',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'cascade'
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    aiAgentId: uuid('ai_agent_id').references(() => aiAgents.id, { onDelete: 'set null' }),
    title: text('title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('copilot_threads_workspace_conv_idx').on(
      table.workspaceId,
      table.conversationId,
      table.updatedAt
    ),
    index('copilot_threads_workspace_user_idx').on(table.workspaceId, table.userId, table.updatedAt)
  ]
)

export const copilotMessages = pgTable(
  'copilot_messages',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => copilotThreads.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    stepsJson: jsonb('steps_json').$type<unknown[]>().notNull().default([]),
    citationsJson: jsonb('citations_json').$type<unknown[]>().notNull().default([]),
    suggestedReplyMarkdown: text('suggested_reply_markdown'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('copilot_messages_workspace_thread_created_idx').on(
      table.workspaceId,
      table.threadId,
      table.createdAt
    )
  ]
)

export const aiMonitors = pgTable(
  'ai_monitors',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    descriptionPrompt: text('description_prompt').notNull(),
    excludePrompt: text('exclude_prompt'),
    enabled: boolean('enabled').notNull().default(true),
    lastBackfilledAt: timestamp('last_backfilled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('ai_monitors_workspace_enabled_idx').on(table.workspaceId, table.enabled)]
)

export const aiMonitorMatches = pgTable(
  'ai_monitor_matches',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    monitorId: uuid('monitor_id')
      .notNull()
      .references(() => aiMonitors.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    matchedAt: timestamp('matched_at', { withTimezone: true }).notNull().defaultNow(),
    confidence: doublePrecision('confidence').notNull().default(0.5),
    rationale: text('rationale')
  },
  (table) => [
    index('ai_monitor_matches_workspace_matched_idx').on(
      table.workspaceId,
      table.monitorId,
      table.matchedAt
    )
  ]
)

export const aiKbSuggestions = pgTable(
  'ai_kb_suggestions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    aiAgentId: uuid('ai_agent_id').references(() => aiAgents.id, { onDelete: 'set null' }),
    sourceConversationId: uuid('source_conversation_id').references(() => conversations.id, {
      onDelete: 'set null'
    }),
    question: text('question').notNull(),
    proposedAnswerMarkdown: text('proposed_answer_markdown').notNull(),
    status: text('status').notNull().default('pending'),
    publishedArticleId: uuid('published_article_id').references(() => kbArticles.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_kb_suggestions_workspace_status_idx').on(
      table.workspaceId,
      table.status,
      table.createdAt
    )
  ]
)
