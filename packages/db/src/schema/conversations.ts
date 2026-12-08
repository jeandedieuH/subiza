import { type AttachmentDto, generateUuidV7 } from '@subiza/shared'
import {
  bigint,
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
import { contacts } from './contacts'
import { teams, workspaces } from './tenancy'

export const workspaceSequences = pgTable('workspace_sequences', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0)
})

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull().default('widget'),
    status: text('status').notNull().default('open'),
    priority: text('priority').notNull().default('normal'),
    assigneeId: uuid('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
    subject: text('subject'),
    tagsText: text('tags_text').array().notNull().default([]),
    snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
    slaPolicyId: uuid('sla_policy_id'),
    firstResponseDueAt: timestamp('first_response_due_at', { withTimezone: true }),
    resolutionDueAt: timestamp('resolution_due_at', { withTimezone: true }),
    firstRespondedAt: timestamp('first_responded_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    lastEventId: uuid('last_event_id'),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }),
    lastEventPreview: text('last_event_preview'),
    lastCustomerMessageAt: timestamp('last_customer_message_at', { withTimezone: true }),
    lastAgentMessageAt: timestamp('last_agent_message_at', { withTimezone: true }),
    snoozeWakeReason: text('snooze_wake_reason'),
    aiHandoffReason: text('ai_handoff_reason'),
    reopenedCount: integer('reopened_count').notNull().default(0),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('conversations_workspace_status_last_event_idx').on(
      table.workspaceId,
      table.status,
      table.lastEventAt
    ),
    index('conversations_workspace_assignee_status_idx').on(
      table.workspaceId,
      table.assigneeId,
      table.status
    ),
    index('conversations_workspace_contact_idx').on(table.workspaceId, table.contactId)
  ]
)

export const timelineEvents = pgTable(
  'timeline_events',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    seqNum: bigint('seq_num', { mode: 'number' }).notNull(),
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    actorName: text('actor_name'),
    eventType: text('event_type').notNull(),
    visibility: text('visibility').notNull().default('public'),
    bodyMarkdown: text('body_markdown').notNull(),
    bodyHtmlSanitized: text('body_html_sanitized'),
    attachmentsJson: jsonb('attachments_json').$type<AttachmentDto[]>().notNull().default([]),
    channelMetaJson: jsonb('channel_meta_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    replyToEventId: uuid('reply_to_event_id'),
    deliveryStatus: text('delivery_status'),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    translationsJson: jsonb('translations_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    transcriptText: text('transcript_text'),
    interactivePayloadJson: jsonb('interactive_payload_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('timeline_events_workspace_seq_uidx').on(table.workspaceId, table.seqNum),
    index('timeline_events_workspace_conv_created_idx').on(
      table.workspaceId,
      table.conversationId,
      table.createdAt
    ),
    index('timeline_events_workspace_reply_to_idx').on(
      table.workspaceId,
      table.conversationId,
      table.replyToEventId
    ),
    index('timeline_events_workspace_delivery_status_idx').on(
      table.workspaceId,
      table.deliveryStatus
    )
  ]
)

export const attachments = pgTable(
  'attachments',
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
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedByType: text('uploaded_by_type').notNull(),
    uploadedById: uuid('uploaded_by_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('attachments_workspace_conv_idx').on(table.workspaceId, table.conversationId)]
)
