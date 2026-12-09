import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  eq,
  runMigrations,
  users,
  workspaceMembers,
  workspaceSubscriptions,
  workspaces,
  workspaceUsageMonthly
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import {
  canAddWorkspaceMember,
  releaseOverQuotaConversations,
  reserveConversationQuota,
  resolveWorkspaceEntitlement,
  userCanAccessWorkspaceOnCurrentPlan
} from '../libs/entitlements'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)
const cloudEnv = { SUBIZA_DEPLOYMENT_MODE: 'cloud' as const }

describe.skipIf(!hasDbEnv)('cloud entitlement enforcement (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const userIds = [generateUuidV7(), generateUuidV7(), generateUuidV7()]

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await runMigrations({ adminPool: clients.adminPool })
    await clients.adminDb.insert(workspaces).values({
      id: workspaceId,
      slug: `entitle-${workspaceId.slice(0, 8)}`,
      name: 'Entitlement test workspace',
      planTier: 'free',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
    await clients.adminDb.insert(workspaceSubscriptions).values({
      id: generateUuidV7(),
      workspaceId,
      planTier: 'free',
      seatLimit: 2,
      billingProvider: 'none',
      status: 'active'
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.adminDb.delete(users).where(eq(users.id, userIds[0] as string))
    await clients.adminDb.delete(users).where(eq(users.id, userIds[1] as string))
    await clients.adminDb.delete(users).where(eq(users.id, userIds[2] as string))
    await clients.close()
  })

  test('concurrent quota reservations cannot oversell the final Free conversation slot', async () => {
    const month = new Date().toISOString().slice(0, 7)
    await clients.adminDb.insert(workspaceUsageMonthly).values({
      id: generateUuidV7(),
      workspaceId,
      month,
      conversationsStarted: 299,
      overQuotaConversations: 0
    })
    const entitlement = await resolveWorkspaceEntitlement({
      dbClients: clients,
      workspaceId,
      env: cloudEnv
    })
    expect(entitlement.monthlyConversationLimit).toBe(300)

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        clients.adminDb.transaction(async (tx) =>
          reserveConversationQuota({ tx, entitlement, workspaceId })
        )
      )
    )
    expect(results.filter((result) => result.allowed)).toHaveLength(1)
    expect(results.filter((result) => result.overQuota)).toHaveLength(7)

    const [usage] = await clients.adminDb
      .select()
      .from(workspaceUsageMonthly)
      .where(eq(workspaceUsageMonthly.workspaceId, workspaceId))
    expect(usage?.conversationsStarted).toBe(300)
    expect(usage?.overQuotaConversations).toBe(7)
  })

  test('over-quota conversations stay quarantined at cap and release in arrival order after upgrade', async () => {
    const contactId = generateUuidV7()
    await clients.adminDb
      .insert(contacts)
      .values({ id: contactId, workspaceId, name: 'Quota customer' })
    const first = generateUuidV7()
    const second = generateUuidV7()
    const base = new Date()
    await clients.adminDb.insert(conversations).values([
      {
        id: first,
        workspaceId,
        contactId,
        channel: 'email',
        status: 'over_quota',
        createdAt: base,
        updatedAt: base
      },
      {
        id: second,
        workspaceId,
        contactId,
        channel: 'email',
        status: 'over_quota',
        createdAt: new Date(base.getTime() + 1000),
        updatedAt: new Date(base.getTime() + 1000)
      }
    ])

    expect(
      await releaseOverQuotaConversations({ dbClients: clients, workspaceId, env: cloudEnv })
    ).toBe(0)

    await clients.adminDb
      .update(workspaceSubscriptions)
      .set({ planTier: 'growth', seatLimit: null, billingProvider: 'manual' })
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    expect(
      await releaseOverQuotaConversations({ dbClients: clients, workspaceId, env: cloudEnv })
    ).toBe(2)

    const rows = await clients.adminDb
      .select()
      .from(conversations)
      .where(eq(conversations.workspaceId, workspaceId))
    expect(rows.find((row) => row.id === first)?.status).toBe('open')
    expect(rows.find((row) => row.id === second)?.status).toBe('open')
  })

  test('Free seat limit blocks extra members and owner/earliest-member access survives downgrade', async () => {
    await clients.adminDb.insert(users).values(
      userIds.map((id, index) => ({
        id,
        name: `Entitlement user ${index}`,
        email: `entitlement-${id.replaceAll('-', '')}@example.com`
      }))
    )
    const now = Date.now()
    await clients.adminDb.insert(workspaceMembers).values([
      {
        id: generateUuidV7(),
        workspaceId,
        userId: userIds[0] as string,
        role: 'owner',
        createdAt: new Date(now)
      },
      {
        id: generateUuidV7(),
        workspaceId,
        userId: userIds[1] as string,
        role: 'agent',
        createdAt: new Date(now + 1000)
      },
      {
        id: generateUuidV7(),
        workspaceId,
        userId: userIds[2] as string,
        role: 'agent',
        createdAt: new Date(now + 2000)
      }
    ])
    await clients.adminDb
      .update(workspaceSubscriptions)
      .set({ planTier: 'free', seatLimit: 2, billingProvider: 'none' })
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))

    const seatCheck = await canAddWorkspaceMember({
      dbClients: clients,
      workspaceId,
      env: cloudEnv
    })
    expect(seatCheck.allowed).toBe(false)
    expect(seatCheck.seatLimit).toBe(2)

    await expect(
      userCanAccessWorkspaceOnCurrentPlan({
        dbClients: clients,
        workspaceId,
        userId: userIds[0] as string,
        env: cloudEnv
      })
    ).resolves.toBe(true)
    await expect(
      userCanAccessWorkspaceOnCurrentPlan({
        dbClients: clients,
        workspaceId,
        userId: userIds[1] as string,
        env: cloudEnv
      })
    ).resolves.toBe(true)
    await expect(
      userCanAccessWorkspaceOnCurrentPlan({
        dbClients: clients,
        workspaceId,
        userId: userIds[2] as string,
        env: cloudEnv
      })
    ).resolves.toBe(false)
  })
})
