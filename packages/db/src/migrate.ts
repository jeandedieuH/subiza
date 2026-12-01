import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import type { Pool } from 'pg'

const MIGRATION_ADVISORY_LOCK_ID = 782492001

export interface RunMigrationsInput {
  adminPool: Pool
  migrationsFolder?: string
}

function resolveMigrationsFolder(explicit?: string): string {
  if (explicit) return explicit
  if (process.env.SUBIZA_MIGRATIONS_DIR) return process.env.SUBIZA_MIGRATIONS_DIR

  const candidates = [
    resolve(import.meta.dir, '../drizzle'),
    resolve(process.cwd(), 'packages/db/drizzle'),
    resolve(import.meta.dir, '../../../packages/db/drizzle')
  ]

  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, 'meta/_journal.json'))) {
      return candidate
    }
  }

  throw new Error(`Unable to locate Drizzle migrations folder in: ${candidates.join(', ')}`)
}

/**
 * Acquires a PostgreSQL session advisory lock before running Drizzle migrations
 * so concurrent container startups never race during AUTO_MIGRATE=true boots.
 */
export async function runMigrations({
  adminPool,
  migrationsFolder
}: RunMigrationsInput): Promise<void> {
  const folder = resolveMigrationsFolder(migrationsFolder)
  const client = await adminPool.connect()
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_ID])
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: folder })
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_ADVISORY_LOCK_ID])
    } finally {
      client.release()
    }
  }
}
