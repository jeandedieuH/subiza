import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { generateUuidV7 } from '@subiza/shared'
import { eq } from 'drizzle-orm'
import {
  createDbClients,
  type DbClients,
  runMigrations,
  teams,
  withWorkspace,
  workspaces
} from '../index'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('PostgreSQL Row-Level Security (subiza_app)', () => {
  let clients: DbClients
  const wsA = generateUuidV7()
  const wsB = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({
      appUrl: appUrl as string,
      adminUrl: adminUrl as string
    })

    await runMigrations({ adminPool: clients.adminPool })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsA,
        slug: `rls-a-${wsA.slice(0, 8)}`,
        name: 'Workspace A',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        slug: 'team-a',
        name: 'Alpha Team'
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsB,
        slug: `rls-b-${wsB.slice(0, 8)}`,
        name: 'Workspace B',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        slug: 'team-b',
        name: 'Beta Team'
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsA))
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsB))
    await clients.close()
  })

  test('returns zero rows when queried without withWorkspace() RLS context', async () => {
    const unscoped = await clients.appDb.select().from(teams)
    expect(unscoped.length).toBe(0)
  })

  test('Workspace A context cannot read or modify Workspace B teams', async () => {
    const visibleToA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx.select().from(teams)
    })

    expect(visibleToA.length).toBe(1)
    expect(visibleToA[0]?.workspaceId).toBe(wsA)
    expect(visibleToA[0]?.slug).toBe('team-a')

    // Attempting to update Workspace B rows while scoped to Workspace A affects 0 rows
    const updated = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx
        .update(teams)
        .set({ name: 'Tampered' })
        .where(eq(teams.workspaceId, wsB))
        .returning({ id: teams.id })
    })
    expect(updated.length).toBe(0)

    // Attempting to insert a row claiming workspaceId = wsB while scoped to wsA fails RLS WITH CHECK
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(teams).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          slug: 'forged',
          name: 'Forged'
        })
      })
    ).rejects.toThrow()
  })
})
