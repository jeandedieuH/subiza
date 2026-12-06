import { generateUuidV7, type NotificationKind } from '@subiza/shared'
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { users } from './auth'
import { conversations, timelineEvents } from './conversations'
import { workspaces } from './tenancy'

export const DEFAULT_SUBSCRIBED_NOTIFICATION_EVENTS: NotificationKind[] = [
  'mention',
  'assigned',
  'sla_warning',
  'sla_breach',
  'mcp_approval'
]

export const agentNotifications = pgTable(
  'agent_notifications',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'cascade'
    }),
    timelineEventId: uuid('timeline_event_id').references(() => timelineEvents.id, {
      onDelete: 'set null'
    }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    bodyPreview: text('body_preview').notNull().default(''),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('agent_notifications_workspace_user_created_idx').on(
      table.workspaceId,
      table.userId,
      table.createdAt
    ),
    index('agent_notifications_workspace_user_read_idx').on(
      table.workspaceId,
      table.userId,
      table.readAt
    )
  ]
)

export const agentNotificationPreferences = pgTable(
  'agent_notification_preferences',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    desktopEnabled: boolean('desktop_enabled').notNull().default(true),
    soundEnabled: boolean('sound_enabled').notNull().default(true),
    emailDigestMode: text('email_digest_mode').notNull().default('off'),
    subscribedEventsJson: jsonb('subscribed_events_json')
      .$type<NotificationKind[]>()
      .notNull()
      .default(DEFAULT_SUBSCRIBED_NOTIFICATION_EVENTS),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('agent_notification_preferences_workspace_user_uidx').on(
      table.workspaceId,
      table.userId
    )
  ]
)

export const agentPushSubscriptions = pgTable(
  'agent_push_subscriptions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('web_push'),
    endpointOrToken: text('endpoint_or_token').notNull(),
    p256dh: text('p256dh'),
    authSecret: text('auth_secret'),
    deviceName: text('device_name'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('agent_push_subscriptions_workspace_user_endpoint_uidx').on(
      table.workspaceId,
      table.userId,
      table.endpointOrToken
    )
  ]
)

export const conversationReadStates = pgTable(
  'conversation_read_states',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.conversationId, table.userId] }),
    index('conversation_read_states_workspace_user_idx').on(table.workspaceId, table.userId)
  ]
)
