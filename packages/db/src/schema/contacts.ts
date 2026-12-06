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
import { users } from './auth'
import { workspaces } from './tenancy'

export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    domain: text('domain'),
    description: text('description'),
    logoUrl: text('logo_url'),
    attributesJson: jsonb('attributes_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    // SQL migration uses a partial unique index on lower(domain); Drizzle-side declaration
    // only documents column ordering since migrations in this repo are handwritten SQL.
    uniqueIndex('companies_workspace_domain_uidx').on(table.workspaceId, table.domain),
    index('companies_workspace_name_idx').on(table.workspaceId, table.name)
  ]
)

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    companyId: uuid('company_id').references(() => companies.id, { onDelete: 'set null' }),
    name: text('name'),
    primaryEmail: text('primary_email'),
    phone: text('phone'),
    locale: text('locale').notNull().default('en'),
    timezone: text('timezone'),
    avatarUrl: text('avatar_url'),
    location: text('location'),
    socialProfilesJson: jsonb('social_profiles_json')
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    attributesJson: jsonb('attributes_json').$type<Record<string, unknown>>().notNull().default({}),
    blockedAt: timestamp('blocked_at', { withTimezone: true }),
    blockedReason: text('blocked_reason'),
    mergedIntoContactId: uuid('merged_into_contact_id'),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('contacts_workspace_email_idx').on(table.workspaceId, table.primaryEmail),
    index('contacts_workspace_last_seen_idx').on(table.workspaceId, table.lastSeenAt),
    index('contacts_workspace_company_idx').on(table.workspaceId, table.companyId),
    index('contacts_workspace_blocked_idx').on(table.workspaceId, table.blockedAt)
  ]
)

export const contactIdentities = pgTable(
  'contact_identities',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    identifier: text('identifier').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('contact_identities_workspace_provider_identifier_uidx').on(
      table.workspaceId,
      table.provider,
      table.identifier
    ),
    index('contact_identities_workspace_contact_idx').on(table.workspaceId, table.contactId)
  ]
)

export const contactNotes = pgTable(
  'contact_notes',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    source: text('source').notNull().default('agent'),
    bodyMarkdown: text('body_markdown').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('contact_notes_workspace_contact_created_idx').on(
      table.workspaceId,
      table.contactId,
      table.createdAt
    )
  ]
)

export const customAttributeDefinitions = pgTable(
  'custom_attribute_definitions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    displayName: text('display_name').notNull(),
    dataType: text('data_type').notNull(),
    optionsJson: jsonb('options_json').$type<string[]>().notNull().default([]),
    description: text('description'),
    required: boolean('required').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('custom_attribute_definitions_workspace_scope_key_uidx').on(
      table.workspaceId,
      table.scope,
      table.key
    )
  ]
)

export const savedSegments = pgTable(
  'saved_segments',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    scope: text('scope').notNull(),
    filtersJson: jsonb('filters_json').$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('saved_segments_workspace_scope_name_uidx').on(
      table.workspaceId,
      table.scope,
      table.name
    )
  ]
)

export interface ContactImportErrorRow {
  row: number
  message: string
}

export const contactImportJobs = pgTable(
  'contact_import_jobs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    totalRows: integer('total_rows').notNull().default(0),
    processedRows: integer('processed_rows').notNull().default(0),
    createdCount: integer('created_count').notNull().default(0),
    updatedCount: integer('updated_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    errorCount: integer('error_count').notNull().default(0),
    errorsJson: jsonb('errors_json').$type<ContactImportErrorRow[]>().notNull().default([]),
    columnMappingJson: jsonb('column_mapping_json')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true })
  },
  (table) => [
    index('contact_import_jobs_workspace_created_idx').on(table.workspaceId, table.createdAt)
  ]
)
