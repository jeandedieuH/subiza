import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  aiCreditLedger,
  aiUsageLedger,
  and,
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  eq,
  grantAiCreditLot,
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
import {
  invalidatePlatformAiCache,
  resolveEffectiveWorkspaceAi
} from '../modules/ai/managed-runtime'
import { recordUsage } from '../modules/ai/service'
import { requireWorkspaceAccess } from '../modules/workspaces/service'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)
const cloudEnv = { SUBIZA_DEPLOYMENT_MODE: 'cloud' as const, ADMIN_ALLOWLIST_EMAILS: '' }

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

  test('verified platform-admin ownership grants enterprise-equivalent access dynamically', async () => {
    const adminUserId = generateUuidV7()
    const adminEmail = `platform-admin-${adminUserId.replaceAll('-', '')}@example.com`
    const exemptEnv = {
      ...cloudEnv,
      ADMIN_ALLOWLIST_EMAILS: `  ${adminEmail.toUpperCase()}  `
    }
    await clients.adminDb.insert(users).values({
      id: adminUserId,
      name: 'Platform admin owner',
      email: adminEmail,
      emailVerified: false
    })
    await clients.adminDb
      .update(workspaceMembers)
      .set({ userId: adminUserId })
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, userIds[0] as string)
        )
      )

    try {
      const unverified = await resolveWorkspaceEntitlement({
        dbClients: clients,
        workspaceId,
        env: exemptEnv
      })
      expect(unverified.isPlatformAdminExempt).toBe(false)
      expect(unverified.planTier).toBe('free')

      await clients.adminDb
        .update(users)
        .set({ emailVerified: true })
        .where(eq(users.id, adminUserId))

      const exempt = await resolveWorkspaceEntitlement({
        dbClients: clients,
        workspaceId,
        env: exemptEnv
      })
      expect(exempt.isPlatformAdminExempt).toBe(true)
      expect(exempt.planTier).toBe('enterprise')
      expect(exempt.seatLimit).toBeNull()
      expect(exempt.monthlyConversationLimit).toBeNull()

      const seatCheck = await canAddWorkspaceMember({
        dbClients: clients,
        workspaceId,
        env: exemptEnv
      })
      expect(seatCheck.allowed).toBe(true)
      expect(seatCheck.seatLimit).toBeNull()
      await expect(
        userCanAccessWorkspaceOnCurrentPlan({
          dbClients: clients,
          workspaceId,
          userId: userIds[2] as string,
          env: exemptEnv
        })
      ).resolves.toBe(true)
      await expect(
        requireWorkspaceAccess({
          db: clients.appDb,
          workspaceId,
          userId: userIds[2] as string,
          requiredRole: 'agent',
          env: exemptEnv
        })
      ).resolves.toEqual({ role: 'agent' })
    } finally {
      await clients.adminDb
        .update(workspaceMembers)
        .set({ userId: userIds[0] as string })
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.userId, adminUserId)
          )
        )
      await clients.adminDb.delete(users).where(eq(users.id, adminUserId))
    }

    const reverted = await resolveWorkspaceEntitlement({
      dbClients: clients,
      workspaceId,
      env: exemptEnv
    })
    expect(reverted.isPlatformAdminExempt).toBe(false)
    expect(reverted.planTier).toBe('free')
    expect(reverted.seatLimit).toBe(2)
  })

  test('platform-admin exemption bypasses AI plan and credit exhaustion but not suspension', async () => {
    const aiWorkspaceId = generateUuidV7()
    const adminOwnerId = generateUuidV7()
    const regularOwnerId = generateUuidV7()
    const aiAdminEmail = `ai-admin-${adminOwnerId.replaceAll('-', '')}@example.com`
    const aiEnv = {
      ...cloudEnv,
      ADMIN_ALLOWLIST_EMAILS: aiAdminEmail,
      AI_GATEWAY_API_KEY: 'vck_test_key'
    }
    const keyConfig = {
      currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    }
    const configuredModels = {
      routerModel: 'openai:gpt-4o-mini',
      agentModel: 'openai:gpt-4o-mini',
      copilotModel: 'openai:gpt-4o'
    }
    const resolveAi = () =>
      resolveEffectiveWorkspaceAi({
        dbClients: clients,
        keyConfig,
        env: aiEnv,
        workspaceId: aiWorkspaceId,
        configuredAutonomyMode: 'autonomous',
        configuredModels
      })

    try {
      await clients.adminDb.insert(users).values([
        {
          id: adminOwnerId,
          name: 'AI admin owner',
          email: aiAdminEmail,
          emailVerified: true
        },
        {
          id: regularOwnerId,
          name: 'AI regular owner',
          email: `ai-regular-${regularOwnerId}@example.com`,
          emailVerified: true
        }
      ])
      await clients.adminDb.insert(workspaces).values({
        id: aiWorkspaceId,
        slug: `ai-exempt-${aiWorkspaceId.slice(0, 8)}`,
        name: 'AI exemption test workspace',
        planTier: 'growth',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await clients.adminDb.insert(workspaceMembers).values({
        id: generateUuidV7(),
        workspaceId: aiWorkspaceId,
        userId: adminOwnerId,
        role: 'owner'
      })
      await clients.adminDb.insert(workspaceSubscriptions).values({
        id: generateUuidV7(),
        workspaceId: aiWorkspaceId,
        planTier: 'growth',
        seatLimit: null,
        aiCreditBalance: 0,
        billingProvider: 'manual',
        status: 'active'
      })

      invalidatePlatformAiCache()
      const exempt = await resolveAi()
      expect(exempt.isPlatformAdminExempt).toBe(true)
      expect(exempt.planTier).toBe('enterprise')
      expect(exempt.managed.quotaExceeded).toBe(false)
      expect(exempt.effectiveAutonomyMode).toBe('autonomous')
      expect(exempt.blockedReason).toBeNull()

      await clients.adminDb
        .update(workspaceMembers)
        .set({ userId: regularOwnerId })
        .where(
          and(
            eq(workspaceMembers.workspaceId, aiWorkspaceId),
            eq(workspaceMembers.userId, adminOwnerId)
          )
        )
      const nonExempt = await resolveAi()
      expect(nonExempt.isPlatformAdminExempt).toBe(false)
      expect(nonExempt.planTier).toBe('growth')
      expect(nonExempt.managed.quotaExceeded).toBe(true)

      await clients.adminDb
        .update(workspaces)
        .set({ planTier: 'free' })
        .where(eq(workspaces.id, aiWorkspaceId))
      const freeNonExempt = await resolveAi()
      expect(freeNonExempt.blockedReason).toBe('AI is not included in the Free plan')

      await clients.adminDb
        .update(workspaceMembers)
        .set({ userId: adminOwnerId })
        .where(
          and(
            eq(workspaceMembers.workspaceId, aiWorkspaceId),
            eq(workspaceMembers.userId, regularOwnerId)
          )
        )
      const freeExempt = await resolveAi()
      expect(freeExempt.isPlatformAdminExempt).toBe(true)
      expect(freeExempt.effectiveAutonomyMode).toBe('autonomous')
      expect(freeExempt.blockedReason).toBeNull()

      await clients.adminDb
        .update(workspaces)
        .set({ status: 'suspended' })
        .where(eq(workspaces.id, aiWorkspaceId))
      const suspendedExempt = await resolveAi()
      expect(suspendedExempt.effectiveAutonomyMode).toBe('off')
      expect(suspendedExempt.blockedReason).toBe('Workspace is suspended')
    } finally {
      await clients.adminDb.delete(workspaces).where(eq(workspaces.id, aiWorkspaceId))
      await clients.adminDb.delete(users).where(eq(users.id, adminOwnerId))
      await clients.adminDb.delete(users).where(eq(users.id, regularOwnerId))
    }
  })

  test('exempt managed AI usage is metered without consuming credit lots', async () => {
    const regularWorkspaceId = generateUuidV7()
    const exemptWorkspaceId = generateUuidV7()
    const createCreditWorkspace = async (id: string, slugPrefix: string) => {
      await clients.adminDb.insert(workspaces).values({
        id,
        slug: `${slugPrefix}-${id.slice(0, 8)}`,
        name: 'AI credit exemption test workspace',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await clients.adminDb.insert(workspaceSubscriptions).values({
        id: generateUuidV7(),
        workspaceId: id,
        planTier: 'growth',
        seatLimit: null,
        billingProvider: 'manual',
        status: 'active'
      })
      await grantAiCreditLot({
        db: clients.adminDb,
        workspaceId: id,
        credits: 10,
        sourceType: 'topup',
        expiresAt: new Date(Date.now() + 30 * 86_400_000)
      })
    }
    const usage = [
      {
        provider: 'gateway',
        model: 'test-model',
        tier: 'router' as const,
        inputTokens: 10,
        outputTokens: 5,
        cachedTokens: 0,
        estimatedCostUsd: 0.005,
        latencyMs: 12,
        billingSource: 'managed' as const
      }
    ]

    try {
      await createCreditWorkspace(regularWorkspaceId, 'ai-regular')
      await createCreditWorkspace(exemptWorkspaceId, 'ai-exempt')

      await recordUsage({
        dbClients: clients,
        workspaceId: regularWorkspaceId,
        conversationId: null,
        usage,
        isPlatformAdminExempt: false
      })
      await recordUsage({
        dbClients: clients,
        workspaceId: exemptWorkspaceId,
        conversationId: null,
        usage,
        isPlatformAdminExempt: true
      })

      const meteredRows = await clients.adminDb
        .select()
        .from(aiUsageLedger)
        .where(eq(aiUsageLedger.workspaceId, exemptWorkspaceId))
      expect(meteredRows).toHaveLength(1)
      expect(meteredRows[0]?.inputTokens).toBe(10)
      expect(meteredRows[0]?.estimatedCostUsd).toBe(0.005)

      const [regularSubscription] = await clients.adminDb
        .select({ balance: workspaceSubscriptions.aiCreditBalance })
        .from(workspaceSubscriptions)
        .where(eq(workspaceSubscriptions.workspaceId, regularWorkspaceId))
      const [exemptSubscription] = await clients.adminDb
        .select({ balance: workspaceSubscriptions.aiCreditBalance })
        .from(workspaceSubscriptions)
        .where(eq(workspaceSubscriptions.workspaceId, exemptWorkspaceId))
      expect(regularSubscription?.balance).toBe(9)
      expect(exemptSubscription?.balance).toBe(10)

      const exemptCreditLedger = await clients.adminDb
        .select()
        .from(aiCreditLedger)
        .where(eq(aiCreditLedger.workspaceId, exemptWorkspaceId))
      expect(exemptCreditLedger.some((row) => row.reason === 'usage')).toBe(false)
    } finally {
      await clients.adminDb.delete(workspaces).where(eq(workspaces.id, regularWorkspaceId))
      await clients.adminDb.delete(workspaces).where(eq(workspaces.id, exemptWorkspaceId))
    }
  })
})
