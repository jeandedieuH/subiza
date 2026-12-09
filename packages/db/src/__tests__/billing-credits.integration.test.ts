import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { generateUuidV7 } from '@subiza/shared'
import { eq } from 'drizzle-orm'
import {
  aiCreditLedger,
  aiCreditLots,
  consumeAiCredits,
  createDbClients,
  type DbClients,
  ensureMonthlyAiCreditGrant,
  expireDueAiCreditLots,
  grantAiCreditLot,
  runMigrations,
  workspaceSubscriptions,
  workspaces
} from '../index'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('AI credit lots (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await runMigrations({ adminPool: clients.adminPool })
    await clients.adminDb.insert(workspaces).values({
      id: workspaceId,
      slug: `credits-${workspaceId.slice(0, 8)}`,
      name: 'Credit test workspace',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
    await clients.adminDb.insert(workspaceSubscriptions).values({
      id: generateUuidV7(),
      workspaceId,
      planTier: 'growth',
      seatLimit: null,
      billingProvider: 'manual',
      status: 'active'
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('consumes monthly credits before oldest-expiring top-up lots and writes usage ledger rows', async () => {
    const future = new Date(Date.now() + 30 * 86_400_000)
    const sooner = new Date(Date.now() + 60 * 86_400_000)
    const later = new Date(Date.now() + 90 * 86_400_000)
    const monthly = await grantAiCreditLot({
      db: clients.adminDb,
      workspaceId,
      credits: 100,
      sourceType: 'monthly_grant',
      grantMonth: '2999-01',
      expiresAt: future
    })
    const firstTopup = await grantAiCreditLot({
      db: clients.adminDb,
      workspaceId,
      credits: 50,
      sourceType: 'topup',
      expiresAt: sooner
    })
    const secondTopup = await grantAiCreditLot({
      db: clients.adminDb,
      workspaceId,
      credits: 50,
      sourceType: 'topup',
      expiresAt: later
    })
    expect(monthly && firstTopup && secondTopup).toBeTruthy()

    expect(await consumeAiCredits({ dbClients: clients, workspaceId, credits: 120 })).toBe(true)
    const lots = await clients.adminDb
      .select()
      .from(aiCreditLots)
      .where(eq(aiCreditLots.workspaceId, workspaceId))
    const byId = new Map(lots.map((lot) => [lot.id, lot]))
    expect(byId.get(monthly as string)?.creditsRemaining).toBe(0)
    expect(byId.get(firstTopup as string)?.creditsRemaining).toBe(30)
    expect(byId.get(secondTopup as string)?.creditsRemaining).toBe(50)

    const ledger = await clients.adminDb
      .select()
      .from(aiCreditLedger)
      .where(eq(aiCreditLedger.workspaceId, workspaceId))
    expect(
      ledger.filter((row) => row.reason === 'usage').reduce((sum, row) => sum + row.delta, 0)
    ).toBe(-120)
  })

  test('expires due lots with balancing negative ledger entries', async () => {
    const expiredLot = await grantAiCreditLot({
      db: clients.adminDb,
      workspaceId,
      credits: 10,
      sourceType: 'topup',
      expiresAt: new Date(Date.now() - 1000)
    })
    expect(expiredLot).toBeTruthy()
    const [before] = await clients.adminDb
      .select({ balance: workspaceSubscriptions.aiCreditBalance })
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))

    await expireDueAiCreditLots({ dbClients: clients, workspaceId })
    const [lot] = await clients.adminDb
      .select()
      .from(aiCreditLots)
      .where(eq(aiCreditLots.id, expiredLot as string))
    const [after] = await clients.adminDb
      .select({ balance: workspaceSubscriptions.aiCreditBalance })
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    const expirationRows = await clients.adminDb
      .select()
      .from(aiCreditLedger)
      .where(eq(aiCreditLedger.creditLotId, expiredLot as string))

    expect(lot?.creditsRemaining).toBe(0)
    expect((before?.balance ?? 0) - (after?.balance ?? 0)).toBe(10)
    expect(expirationRows.some((row) => row.reason === 'expiration' && row.delta === -10)).toBe(
      true
    )
  })

  test('monthly grants are unique per workspace/month across repeated fulfillment attempts', async () => {
    const monthWorkspace = generateUuidV7()
    await clients.adminDb.insert(workspaces).values({
      id: monthWorkspace,
      slug: `monthly-${monthWorkspace.slice(0, 8)}`,
      name: 'Monthly grant workspace',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
    await clients.adminDb.insert(workspaceSubscriptions).values({
      id: generateUuidV7(),
      workspaceId: monthWorkspace,
      planTier: 'growth',
      seatLimit: null,
      billingProvider: 'manual',
      status: 'active'
    })

    const now = new Date('2026-05-15T12:00:00Z')
    await ensureMonthlyAiCreditGrant({ dbClients: clients, workspaceId: monthWorkspace, now })
    await ensureMonthlyAiCreditGrant({ dbClients: clients, workspaceId: monthWorkspace, now })
    const monthlyLots = await clients.adminDb
      .select()
      .from(aiCreditLots)
      .where(eq(aiCreditLots.workspaceId, monthWorkspace))
    const [sub] = await clients.adminDb
      .select({ balance: workspaceSubscriptions.aiCreditBalance })
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, monthWorkspace))

    expect(monthlyLots.filter((lot) => lot.sourceType === 'monthly_grant')).toHaveLength(1)
    expect(sub?.balance).toBe(1000)
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, monthWorkspace))
  })
})
