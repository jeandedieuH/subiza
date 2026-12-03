import { generateUuidV7 } from '@subiza/shared'
import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './auth'
import { contacts } from './contacts'
import { workspaces } from './tenancy'

export const gdprRequests = pgTable(
  'gdpr_requests',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    requestType: text('request_type').notNull(),
    status: text('status').notNull().default('pending'),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    error: text('error'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('gdpr_requests_workspace_contact_idx').on(table.workspaceId, table.contactId),
    index('gdpr_requests_workspace_status_idx').on(table.workspaceId, table.status)
  ]
)
