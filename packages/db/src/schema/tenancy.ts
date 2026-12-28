import {
  type BusinessHoursConfig,
  generateUuidV7,
  type WidgetVisibilityConfig,
  type WorkspaceAiPolicy
} from '@subiza/shared'
import { sql } from 'drizzle-orm'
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

export interface PrechatFieldConfig {
  key: string
  label: string
  type: 'text' | 'email' | 'phone' | 'textarea' | 'select'
  required?: boolean
  placeholder?: string
  helpText?: string
  options?: string[]
  attributeKey?: string
}

/** Mirrors `prechatWorkspaceConfigSchema` in @subiza/shared; every key is optional for old rows. */
export interface PrechatConfig {
  enabled?: boolean
  displayMode?: 'always' | 'offline'
  collectName?: boolean
  requireName?: boolean
  collectEmail?: boolean
  title?: string
  introMarkdown?: string
  offlineTitle?: string
  offlineIntro?: string
  submitLabel?: string
  privacyNotice?: string
  privacyUrl?: string
  followUpEmail?: boolean
  fields?: PrechatFieldConfig[]
}

export interface WorkspaceSettings {
  brandColor?: string
  defaultLocale?: string
  timezone?: string
  /** Custom launcher call-to-action text for the web widget; unset uses the localized default. */
  launcherText?: string | undefined
  /** Corner placement of the web chat widget launcher and panel; defaults to bottom-right. */
  widgetPosition?: 'right' | 'left' | undefined
  /** Page-level visibility rules for hiding/showing the floating chat launcher. */
  widgetVisibility?: WidgetVisibilityConfig | undefined
}

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  customDomain: text('custom_domain').unique(),
  planTier: text('plan_tier').notNull().default('oss'),
  status: text('status').notNull().default('active'),
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  suspendedReason: text('suspended_reason'),
  settingsJson: jsonb('settings_json').$type<WorkspaceSettings>().notNull().default({}),
  aiPolicyJson: jsonb('ai_policy_json').$type<Partial<WorkspaceAiPolicy>>().notNull().default({}),
  aiConfigEncrypted: text('ai_config_encrypted'),
  hmacSecretEncrypted: text('hmac_secret_encrypted').notNull(),
  retentionDays: integer('retention_days').notNull().default(365),
  businessHoursJson: jsonb('business_hours_json').$type<BusinessHoursConfig | null>(),
  oooEnabled: boolean('ooo_enabled').notNull().default(false),
  oooMessageMarkdown: text('ooo_message_markdown'),
  autoResolveMinutes: integer('auto_resolve_minutes'),
  whiteLabelHidePoweredBy: boolean('white_label_hide_powered_by').notNull().default(false),
  logoUrl: text('logo_url'),
  prechatConfigJson: jsonb('prechat_config_json').$type<PrechatConfig>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
})

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('agent'),
    customRoleId: uuid('custom_role_id'),
    presenceStatus: text('presence_status').notNull().default('offline'),
    maxConcurrentChats: integer('max_concurrent_chats').notNull().default(10),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('workspace_members_workspace_user_uidx').on(table.workspaceId, table.userId),
    index('workspace_members_user_idx').on(table.userId)
  ]
)

export const teams = pgTable(
  'teams',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    routingMode: text('routing_mode').notNull().default('manual'),
    lastAssignedUserId: uuid('last_assigned_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    businessHoursJson: jsonb('business_hours_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [uniqueIndex('teams_workspace_slug_uidx').on(table.workspaceId, table.slug)]
)

export const teamMembers = pgTable(
  'team_members',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('team_members_workspace_team_user_uidx').on(
      table.workspaceId,
      table.teamId,
      table.userId
    )
  ]
)

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('audit_logs_workspace_created_idx').on(table.workspaceId, table.createdAt)]
)

/**
 * Pending/accepted invitations to join a workspace. Only the SHA-256 hash of the
 * invite token is stored; the raw token lives exclusively in the emailed link.
 * Invitees have no workspace context yet, so token lookups go through the
 * `subiza_find_invitation` SECURITY DEFINER function instead of direct selects.
 */
export const workspaceInvitations = pgTable(
  'workspace_invitations',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull().default('agent'),
    tokenHash: text('token_hash').notNull().unique(),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('workspace_invitations_pending_email_uidx')
      .on(table.workspaceId, table.email)
      .where(sql`accepted_at IS NULL AND revoked_at IS NULL`),
    index('workspace_invitations_email_idx').on(table.email)
  ]
)
