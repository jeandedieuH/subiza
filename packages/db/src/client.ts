import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Client, Pool } from 'pg'
import * as schema from './schema'

export type PgClient = Client

export function createPgClient(connectionString: string): Client {
  return new Client({ connectionString })
}

export type DbClient = NodePgDatabase<typeof schema>
export type DbTransaction = Parameters<Parameters<DbClient['transaction']>[0]>[0]

export interface CreateDbClientsInput {
  appUrl: string
  adminUrl?: string | undefined
}

export interface DbClients {
  appPool: Pool
  appDb: DbClient
  adminPool: Pool
  adminDb: DbClient
  close: () => Promise<void>
}

function createPool(connectionString: string, max: number): Pool {
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
  })
}

export function createDbClients({ appUrl, adminUrl }: CreateDbClientsInput): DbClients {
  const appPool = createPool(appUrl, 15)
  const appDb = drizzle(appPool, { schema })

  const resolvedAdminUrl = adminUrl && adminUrl !== appUrl ? adminUrl : undefined
  const adminPool = resolvedAdminUrl ? createPool(resolvedAdminUrl, 5) : appPool
  const adminDb = resolvedAdminUrl ? drizzle(adminPool, { schema }) : appDb

  async function close(): Promise<void> {
    await appPool.end()
    if (adminPool !== appPool) {
      await adminPool.end()
    }
  }

  return { appPool, appDb, adminPool, adminDb, close }
}
