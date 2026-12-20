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
    idpCertificatePem: text('idp_certificate_pem'),
    ssoUrl: text('sso_url'),
    oidcAuthorizationEndpoint: text('oidc_authorization_endpoint'),
    oidcTokenEndpoint: text('oidc_token_endpoint'),
    oidcUserinfoEndpoint: text('oidc_userinfo_endpoint'),
    oidcJwksUri: text('oidc_jwks_uri'),
    domainVerificationToken: text('domain_verification_token'),
    domainVerifiedAt: timestamp('domain_verified_at', { withTimezone: true }),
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

export const ssoAuthStates = pgTable(
  'sso_auth_states',
  {
    stateId: text('state_id').primaryKey(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => ssoProviders.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('auth_state'),
    codeVerifier: text('code_verifier'),
    nonce: text('nonce'),
    requestId: text('request_id'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('sso_auth_states_expires_idx').on(table.expiresAt)]
)

export const workspaceSubscriptions = pgTable(
  'workspace_subscriptions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .unique()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    billingProvider: text('billing_provider').notNull().default('none'),
    billingInterval: text('billing_interval'),
    polarCustomerId: text('polar_customer_id'),
    polarSubscriptionId: text('polar_subscription_id'),
    planTier: text('plan_tier').notNull().default('free'),
    pendingPlanTier: text('pending_plan_tier'),
    /** Null means unlimited for paid/custom plans. */
    seatLimit: integer('seat_limit'),
    /** Cached fast balance. Credit lots remain the auditable source of truth. */
    aiCreditBalance: integer('ai_credit_balance').notNull().default(0),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
    status: text('status').notNull().default('active'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('workspace_subscriptions_polar_customer_idx').on(table.polarCustomerId),
    index('workspace_subscriptions_period_end_idx').on(table.currentPeriodEnd)
  ]
)

export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    kind: text('kind').notNull(),
    planTier: text('plan_tier'),
    billingInterval: text('billing_interval'),
    creditPack: integer('credit_pack'),
    // Major currency units are stored as double precision because annual USD prices
    // legitimately have fractional values (for example 374.4 after the 20% discount).
    amount: doublePrecision('amount').notNull(),
    currency: text('currency').notNull(),
    txRef: text('tx_ref').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').notNull().default('pending'),
    customerEmail: text('customer_email'),
    phoneNumberEncrypted: text('phone_number_encrypted'),
    phoneNumberMasked: text('phone_number_masked'),
    network: text('network'),
    countryCode: text('country_code'),
    flutterwaveChargeType: text('flutterwave_charge_type'),
    flutterwaveTransactionId: text('flutterwave_transaction_id'),
    polarCheckoutId: text('polar_checkout_id'),
    authorizationJson: jsonb('authorization_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    verificationAttempts: integer('verification_attempts').notNull().default(0),
    nextVerifyAt: timestamp('next_verify_at', { withTimezone: true }),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('payment_intents_tx_ref_uidx').on(table.txRef),
    uniqueIndex('payment_intents_idempotency_uidx').on(table.idempotencyKey),
    uniqueIndex('payment_intents_flw_tx_uidx').on(table.flutterwaveTransactionId),
    index('payment_intents_workspace_status_idx').on(table.workspaceId, table.status),
    index('payment_intents_reconcile_idx').on(table.status, table.nextVerifyAt)
  ]
)

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    paymentIntentId: uuid('payment_intent_id').references(() => paymentIntents.id, {
      onDelete: 'set null'
    }),
    provider: text('provider').notNull(),
    externalEventId: text('external_event_id'),
    eventType: text('event_type').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('payment_events_provider_external_uidx').on(table.provider, table.externalEventId),
    index('payment_events_workspace_idx').on(table.workspaceId, table.createdAt)
  ]
)

export const aiCreditLots = pgTable(
  'ai_credit_lots',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    creditsTotal: integer('credits_total').notNull(),
    creditsRemaining: integer('credits_remaining').notNull(),
    grantMonth: text('grant_month'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    paymentIntentId: uuid('payment_intent_id').references(() => paymentIntents.id, {
      onDelete: 'set null'
    }),
    exhaustedAt: timestamp('exhausted_at', { withTimezone: true }),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_credit_lots_workspace_expiry_idx').on(table.workspaceId, table.expiresAt),
    uniqueIndex('ai_credit_lots_payment_uidx').on(table.paymentIntentId),
    uniqueIndex('ai_credit_lots_workspace_month_uidx').on(
      table.workspaceId,
      table.sourceType,
      table.grantMonth
    )
  ]
)

export const aiCreditLedger = pgTable(
  'ai_credit_ledger',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    creditLotId: uuid('credit_lot_id').references(() => aiCreditLots.id, { onDelete: 'set null' }),
    paymentIntentId: uuid('payment_intent_id').references(() => paymentIntents.id, {
      onDelete: 'set null'
    }),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('ai_credit_ledger_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('ai_credit_ledger_lot_idx').on(table.creditLotId)
  ]
)

export const workspaceUsageMonthly = pgTable(
  'workspace_usage_monthly',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** UTC calendar month in YYYY-MM form. */
    month: text('month').notNull(),
    conversationsStarted: integer('conversations_started').notNull().default(0),
    overQuotaConversations: integer('over_quota_conversations').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('workspace_usage_monthly_workspace_month_uidx').on(table.workspaceId, table.month)
  ]
)
