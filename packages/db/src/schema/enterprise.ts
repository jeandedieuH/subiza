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
import { workspaces } from './tenancy'

export interface CustomRolePermissions {
  conversationScope: 'all' | 'team' | 'assigned_or_unassigned' | 'assigned_only'
  allowedChannelIds: string[]
  contactsAccess: 'none' | 'read' | 'write'
  reportsAccess: boolean
  kbAccess: 'none' | 'read' | 'write'
  workflowsAccess: boolean
  channelsAccess: boolean
  settingsAccess: boolean
}

export const customRoles = pgTable(
  'custom_roles',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    permissionsJson: jsonb('permissions_json').$type<CustomRolePermissions>().notNull().default({
      conversationScope: 'all',
      allowedChannelIds: [],
      contactsAccess: 'write',
      reportsAccess: true,
      kbAccess: 'write',
      workflowsAccess: false,
      channelsAccess: false,
      settingsAccess: false
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('custom_roles_workspace_name_uidx').on(table.workspaceId, table.name),
    index('custom_roles_workspace_idx').on(table.workspaceId)
  ]
)

export const ssoProviders = pgTable(
  'sso_providers',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    providerType: text('provider_type').notNull(),
    domain: text('domain').notNull(),
    issuer: text('issuer').notNull(),
    metadataXmlOrUrl: text('metadata_xml_or_url'),
    clientId: text('client_id'),
    clientSecretEncrypted: text('client_secret_encrypted'),
    defaultRole: text('default_role').notNull().default('agent'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('sso_providers_workspace_domain_uidx').on(table.workspaceId, table.domain)
  ]
)

export const workspaceSubscriptions = pgTable(
  'workspace_subscriptions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .unique()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    stripeCustomerId: text('stripe_customer_id'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    planTier: text('plan_tier').notNull().default('free'),
    seatLimit: integer('seat_limit').notNull().default(5),
    aiCreditBalance: integer('ai_credit_balance').notNull().default(0),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('workspace_subscriptions_stripe_customer_idx').on(table.stripeCustomerId)]
)

export const aiCreditLedger = pgTable(
  'ai_credit_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    stripeInvoiceId: text('stripe_invoice_id'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_credit_ledger_workspace_created_idx').on(table.workspaceId, table.createdAt)
  ]
)
