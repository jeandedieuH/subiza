import { generateUuidV7 } from '@subiza/shared'
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { workspaces } from './tenancy'

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name'),
    primaryEmail: text('primary_email'),
    phone: text('phone'),
    locale: text('locale').notNull().default('en'),
    timezone: text('timezone'),
    attributesJson: jsonb('attributes_json').$type<Record<string, unknown>>().notNull().default({}),
    mergedIntoContactId: uuid('merged_into_contact_id'),
    anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('contacts_workspace_email_idx').on(table.workspaceId, table.primaryEmail),
    index('contacts_workspace_last_seen_idx').on(table.workspaceId, table.lastSeenAt)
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
