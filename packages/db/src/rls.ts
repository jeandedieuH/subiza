import { isValidUuid } from '@subiza/shared'
import { sql } from 'drizzle-orm'
import type { DbClient, DbTransaction } from './client'

export interface WithWorkspaceInput {
  db: DbClient | DbTransaction
  workspaceId: string
}

/**
 * Executes a callback inside a transaction bound to `app.workspace_id` via SET LOCAL.
 * Required for every tenant-scoped query so PostgreSQL RLS policies enforce isolation
 * safely even when connections are pooled.
 */
export async function withWorkspace<T>(
  { db, workspaceId }: WithWorkspaceInput,
  callback: (tx: DbTransaction) => Promise<T>
): Promise<T> {
  if (!isValidUuid(workspaceId)) {
    throw new Error(`Invalid workspaceId passed to withWorkspace: ${workspaceId}`)
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.workspace_id', ${workspaceId}, true)`)
    return callback(tx)
  })
}

export interface WithUserInput {
  db: DbClient | DbTransaction
  userId: string
}

/**
 * Executes a callback inside a transaction bound to `app.user_id` via SET LOCAL.
 * Used exclusively for cross-workspace user membership discovery (e.g. listing workspaces).
 */
export async function withUser<T>(
  { db, userId }: WithUserInput,
  callback: (tx: DbTransaction) => Promise<T>
): Promise<T> {
  if (!isValidUuid(userId)) {
    throw new Error(`Invalid userId passed to withUser: ${userId}`)
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.user_id', ${userId}, true)`)
    return callback(tx)
  })
}
