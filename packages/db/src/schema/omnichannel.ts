import { generateUuidV7 } from '@subiza/shared'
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
import { channelConnections } from './channels'
import { contacts } from './contacts'
import { conversations, timelineEvents } from './conversations'
import { workspaces } from './tenancy'

export const whatsappTemplates = pgTable(
  'whatsapp_templates',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => channelConnections.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    language: text('language').notNull().default('en_US'),
    category: text('category').notNull().default('utility'),
    status: text('status').notNull().default('unknown'),
    bodyText: text('body_text').notNull().default(''),
    componentsJson: jsonb('components_json').$type<unknown[]>().notNull().default([]),
    variablesText: text('variables_text').array().notNull().default([]),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('whatsapp_templates_conn_name_lang_uidx').on(
      table.workspaceId,
      table.connectionId,
      table.name,
      table.language
    ),
    index('whatsapp_templates_workspace_connection_idx').on(table.workspaceId, table.connectionId)
  ]
)

export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id')
      .notNull()
      .references(() => channelConnections.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    timelineEventId: uuid('timeline_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    direction: text('direction').notNull(),
    waMessageId: text('wa_message_id'),
    messageType: text('message_type').notNull().default('text'),
    mediaId: text('media_id'),
    status: text('status').notNull().default('received'),
    templateName: text('template_name'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('whatsapp_messages_conn_wa_id_uidx').on(
      table.workspaceId,
      table.connectionId,
      table.waMessageId
    ),
    index('whatsapp_messages_workspace_conversation_idx').on(
      table.workspaceId,
      table.conversationId
    ),
    index('whatsapp_messages_workspace_direction_created_idx').on(
      table.workspaceId,
      table.direction,
      table.createdAt
    )
  ]
)

export const proactiveWidgetTriggers = pgTable(
  'proactive_widget_triggers',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    priority: integer('priority').notNull().default(100),
    rulesJson: jsonb('rules_json').$type<Record<string, unknown>>().notNull().default({}),
    messageMarkdown: text('message_markdown').notNull(),
    delaySeconds: integer('delay_seconds').notNull().default(0),
    oncePerContact: boolean('once_per_contact').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('proactive_triggers_workspace_enabled_idx').on(table.workspaceId, table.enabled)
  ]
)

export const mobileDevices = pgTable(
  'mobile_devices',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    pushToken: text('push_token').notNull(),
    appVersion: text('app_version'),
    locale: text('locale'),
    timezone: text('timezone'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('mobile_devices_workspace_platform_token_uidx').on(
      table.workspaceId,
      table.platform,
      table.pushToken
    ),
    index('mobile_devices_workspace_contact_idx').on(table.workspaceId, table.contactId)
  ]
)

export const csatRatings = pgTable(
  'csat_ratings',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    comment: text('comment'),
    channel: text('channel').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('csat_workspace_conversation_contact_uidx').on(
      table.workspaceId,
      table.conversationId,
      table.contactId
    ),
    index('csat_workspace_submitted_idx').on(table.workspaceId, table.submittedAt),
    index('csat_workspace_contact_idx').on(table.workspaceId, table.contactId)
  ]
)
