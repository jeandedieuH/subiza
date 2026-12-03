import { generateUuidV7 } from '@subiza/shared'
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { conversations } from './conversations'
import { workspaces } from './tenancy'

export interface ChannelConnectionMetadata {
  uidValidity?: number
  lastUid?: number
  lastError?: string | null
  lastDiscordMessageId?: string
  discordChannelCursors?: Record<string, string>
}

export const channelConnections = pgTable(
  'channel_connections',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    name: text('name').notNull(),
    configEncrypted: text('config_encrypted').notNull(),
    status: text('status').notNull().default('active'),
    metadataJson: jsonb('metadata_json').$type<ChannelConnectionMetadata>().notNull().default({}),
    lastHealthCheckAt: timestamp('last_health_check_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('channel_connections_workspace_provider_idx').on(table.workspaceId, table.provider)
  ]
)

export const emailThreadRefs = pgTable(
  'email_thread_refs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    messageIdHeader: text('message_id_header').notNull(),
    inReplyTo: text('in_reply_to'),
    referencesHeaders: text('references_headers').array().notNull().default([]),
    subjectNormalized: text('subject_normalized'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('email_thread_refs_workspace_message_id_uidx').on(
      table.workspaceId,
      table.messageIdHeader
    ),
    index('email_thread_refs_workspace_conv_idx').on(table.workspaceId, table.conversationId)
  ]
)
