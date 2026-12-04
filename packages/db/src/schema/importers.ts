import { generateUuidV7 } from '@subiza/shared'
import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { users } from './auth'
import { workspaces } from './tenancy'

export interface MigrationImportStatsJson {
  contacts: number
  conversations: number
  messages: number
  kbArticles: number
  skipped: number
}

export const migrationImports = pgTable(
  'migration_imports',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    sourceType: text('source_type').notNull(),
    status: text('status').notNull().default('queued'),
    configEncrypted: text('config_encrypted').notNull(),
    statsJson: jsonb('stats_json')
      .$type<MigrationImportStatsJson>()
      .notNull()
      .default({ contacts: 0, conversations: 0, messages: 0, kbArticles: 0, skipped: 0 }),
    error: text('error'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null'
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true })
  },
  (table) => [
    index('migration_imports_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('migration_imports_workspace_status_idx').on(table.workspaceId, table.status)
  ]
)
