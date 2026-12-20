import { createHash, randomBytes } from 'node:crypto'
import type { BillingInterval, PaidSelfServeTier } from '@subiza/shared'
import { type EnterprisePluginContext, requireEnterpriseWorkspaceRole } from '../types'
import {
  flutterwavePaymentExactlyMatches,
  initiateMobileMoneyCharge,
  isNetworkAllowed,
  resolveMobileMoneyMarket,
  verifyFlutterwaveTransaction
} from './flutterwave'
import {
  createPolarCheckout,
  createPolarCustomerSession,
  describePolarProduct,
  resolvePolarCreditProductId,
  resolvePolarPlanProductId,
  updatePolarSubscription,
  verifyPolarWebhookSignature
} from './polar'

// pg-boss queue names may only contain alphanumerics, underscores, hyphens, periods,
// or forward slashes — colons are rejected at runtime. Core uses dot-separated names
// (ai.turn.process, kb.article.ingest); keep enterprise jobs on the same convention.
const billingJobNames = {
  flutterwaveVerify: 'ee.billing.flutterwave.verify',
  flutterwaveSweep: 'ee.billing.flutterwave.sweep',
  renewalSweep: 'ee.billing.renewal.sweep'
} as const

const PAID_PLAN_TIER_RANK: Record<PaidSelfServeTier, number> = {
  starter: 0,
  growth: 1,
  scale: 2
}

function isPaidPlanTier(value: string | null | undefined): value is PaidSelfServeTier {
  return value === 'starter' || value === 'growth' || value === 'scale'
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

function makeTxRef(): string {
  return `subiza_${randomBytes(18).toString('hex')}`
}

function maskPhone(phone: string): string {
  const normalized = phone.trim()
  return normalized.length <= 4 ? '****' : `${normalized.slice(0, 3)}****${normalized.slice(-3)}`
}

function findStringDeep(value: unknown, keys: string[]): string | null {
  if (!value || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findStringDeep(item, keys)
      if (found) return found
    }
    return null
  }
  const record = value as Record<string, unknown>
  for (const key of keys) {
    if (typeof record[key] === 'string' && record[key]) return record[key] as string
  }
  for (const item of Object.values(record)) {
    const found = findStringDeep(item, keys)
    if (found) return found
  }
  return null
}

function parsePolarDate(value: string | null): Date | null {
  if (!value) return null
  const numeric = Number(value)
  if (Number.isFinite(numeric) && numeric > 1_000_000_000) {
    return new Date(numeric < 10_000_000_000 ? numeric * 1000 : numeric)
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function resolveWorkspaceUuid(
  shared: EnterprisePluginContext['deps']['shared'],
  value: string
): string | null {
  return (
    shared.safeParsePublicId('workspace', value) ??
    (shared.isValidUuid(value) ? value.toLowerCase() : null)
  )
}

async function requireOwner({
  ctx,
  workspaceId,
  userId
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  userId: string
}) {
  return requireEnterpriseWorkspaceRole({ ctx, workspaceId, userId, requiredRole: 'owner' })
}

async function ensureCloudSubscription(ctx: EnterprisePluginContext, workspaceId: string) {
  return ctx.deps.db.ensureWorkspaceSubscription({ db: ctx.dbClients.adminDb, workspaceId })
}

async function hasProviderConflict({
  ctx,
  workspaceId,
  provider
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  provider: 'polar' | 'flutterwave'
}): Promise<boolean> {
  const sub = await ensureCloudSubscription(ctx, workspaceId)
  if (sub.planTier === 'free' || sub.billingProvider === 'none') return false
  return sub.billingProvider !== provider
}

const checkoutAttempts = new Map<string, number[]>()
function assertCheckoutRate(workspaceId: string, userId: string): boolean {
  const key = `${workspaceId}:${userId}`
  const now = Date.now()
  const recent = (checkoutAttempts.get(key) ?? []).filter((time) => now - time < 10 * 60_000)
  if (recent.length >= 8) return false
  recent.push(now)
  checkoutAttempts.set(key, recent)
  return true
}

async function insertPaymentIntent({
  ctx,
  workspaceId,
  provider,
  kind,
  planTier = null,
  billingInterval = null,
  creditPack = null,
  amount,
  currency,
  customerEmail = null,
  phoneNumber = null,
  network = null,
  countryCode = null,
  flutterwaveChargeType = null
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  provider: 'polar' | 'flutterwave'
  kind: 'plan_subscription' | 'ai_credit_topup'
  planTier?: PaidSelfServeTier | null
  billingInterval?: BillingInterval | null
  creditPack?: number | null
  amount: number
  currency: string
  customerEmail?: string | null
  phoneNumber?: string | null
  network?: string | null
  countryCode?: string | null
  flutterwaveChargeType?: string | null
}) {
  const { paymentIntents } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared
  const id = generateUuidV7()
  const now = new Date()
  const [intent] = await ctx.dbClients.adminDb
    .insert(paymentIntents)
    .values({
      id,
      workspaceId,
      provider,
      kind,
      planTier,
      billingInterval,
      creditPack,
      amount: Math.round(amount),
      currency,
      txRef: makeTxRef(),
      idempotencyKey: generateUuidV7(),
      status: 'pending',
      customerEmail,
      // Payment phone numbers are never stored plaintext. A keyed digest preserves duplicate
      // detection value while the UI only receives the masked display form.
      phoneNumberEncrypted: phoneNumber
        ? createHash('sha256').update(`${workspaceId}:${phoneNumber}`).digest('hex')
        : null,
      phoneNumberMasked: phoneNumber ? maskPhone(phoneNumber) : null,
      network,
      countryCode,
      flutterwaveChargeType,
      nextVerifyAt: provider === 'flutterwave' ? now : null,
      expiresAt: addDays(now, 3)
    })
    .returning()
  if (!intent) throw new Error('Failed to create payment intent')
  return intent
}

async function fulfillPaymentIntent({
  ctx,
  intentId,
  polarCustomerId,
  polarSubscriptionId,
  currentPeriodEnd = null
}: {
  ctx: EnterprisePluginContext
  intentId: string
  polarCustomerId?: string | null | undefined
  polarSubscriptionId?: string | null | undefined
  currentPeriodEnd?: Date | null | undefined
}): Promise<boolean> {
  const { eq, paymentIntents } = ctx.deps.db
  const [intent] = await ctx.dbClients.adminDb
    .select()
    .from(paymentIntents)
    .where(eq(paymentIntents.id, intentId))
    .limit(1)
  if (!intent) return false
  if (intent.status === 'succeeded') return true

  const now = new Date()
  if (intent.kind === 'plan_subscription' && isPaidPlanTier(intent.planTier)) {
    const interval = intent.billingInterval === 'annual' ? 'annual' : 'monthly'
    const periodDays = interval === 'annual' ? 365 : 30
    await ctx.deps.db.applyWorkspacePlanTransition({
      dbClients: ctx.dbClients,
      workspaceId: intent.workspaceId,
      planTier: intent.planTier,
      billingProvider: intent.provider === 'polar' ? 'polar' : 'flutterwave',
      billingInterval: interval,
      polarCustomerId: polarCustomerId ?? undefined,
      polarSubscriptionId: polarSubscriptionId ?? undefined,
      currentPeriodEnd: currentPeriodEnd ?? addDays(now, periodDays),
      gracePeriodEndsAt: intent.provider === 'flutterwave' ? addDays(now, periodDays + 3) : null,
      metadata: { paymentIntentId: intent.id, txRef: intent.txRef }
    })
    // Release quarantined over_quota conversations immediately upon plan upgrade.
    await ctx.deps
      .releaseOverQuotaConversations({
        dbClients: ctx.dbClients,
        workspaceId: intent.workspaceId,
        env: ctx.env,
        now
      })
      .catch(() => undefined)
  } else if (intent.kind === 'ai_credit_topup') {
    const granted = await ctx.deps.db.fulfillCreditTopupIntent({
      dbClients: ctx.dbClients,
      paymentIntentId: intent.id
    })
    if (!granted) return false
  } else {
    return false
  }

  await ctx.dbClients.adminDb
    .update(paymentIntents)
    .set({
      status: 'succeeded',
      paidAt: now,
      failureCode: null,
      failureMessage: null,
      updatedAt: now
    })
    .where(eq(paymentIntents.id, intent.id))
  return true
}

async function reconcileFlutterwaveIntent({
  ctx,
  intent
}: {
  ctx: EnterprisePluginContext
  intent: typeof import('@subiza/db').paymentIntents.$inferSelect
}) {
  const { eq, paymentIntents } = ctx.deps.db
  const now = new Date()

  if (!intent.flutterwaveTransactionId) {
    if (
      intent.expiresAt &&
      intent.expiresAt.getTime() < now.getTime() &&
      intent.status !== 'expired'
    ) {
      await ctx.dbClients.adminDb
        .update(paymentIntents)
        .set({
          status: 'expired',
          failureCode: 'expired_before_charge',
          nextVerifyAt: null,
          updatedAt: now
        })
        .where(eq(paymentIntents.id, intent.id))
    }
    return intent
  }

  if (
    intent.status === 'succeeded' ||
    intent.status === 'failed' ||
    intent.status === 'requires_review'
  ) {
    return intent
  }

  const verification = await verifyFlutterwaveTransaction({
    env: ctx.env,
    transactionId: intent.flutterwaveTransactionId
  })
  const exactMatch = flutterwavePaymentExactlyMatches({
    verification,
    txRef: intent.txRef,
    amount: intent.amount,
    currency: intent.currency
  })

  if (verification.successful && exactMatch) {
    await fulfillPaymentIntent({ ctx, intentId: intent.id })
  } else if (verification.successful) {
    await ctx.dbClients.adminDb
      .update(paymentIntents)
      .set({
        status: 'requires_review',
        failureCode: 'verification_mismatch',
        failureMessage:
          'Payment succeeded but reference, currency, or amount did not exactly match the server-side intent',
        lastVerifiedAt: now,
        updatedAt: now
      })
      .where(eq(paymentIntents.id, intent.id))
  } else if (verification.failed) {
    await ctx.dbClients.adminDb
      .update(paymentIntents)
      .set({
        status: 'failed',
        failureCode: 'provider_failed',
        failureMessage: 'Flutterwave marked the payment as failed',
        lastVerifiedAt: now,
        updatedAt: now
      })
      .where(eq(paymentIntents.id, intent.id))
  } else if (intent.expiresAt && intent.expiresAt.getTime() < now.getTime()) {
    await ctx.dbClients.adminDb
      .update(paymentIntents)
      .set({
        status: 'expired',
        failureCode: 'verification_expired',
        failureMessage: 'Payment was not completed before the verification window expired',
        lastVerifiedAt: now,
        nextVerifyAt: null,
        verificationAttempts: intent.verificationAttempts + 1,
        updatedAt: now
      })
      .where(eq(paymentIntents.id, intent.id))
  } else {
    await ctx.dbClients.adminDb
      .update(paymentIntents)
      .set({
        verificationAttempts: intent.verificationAttempts + 1,
        lastVerifiedAt: now,
        nextVerifyAt: new Date(
          now.getTime() +
            Math.min(3_600_000, 30_000 * 2 ** Math.min(intent.verificationAttempts, 6))
        ),
        updatedAt: now
      })
      .where(eq(paymentIntents.id, intent.id))
  }

  return (
    (
      await ctx.dbClients.adminDb
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, intent.id))
        .limit(1)
    )[0] ?? intent
  )
}

function serializeIntent(
  intent: typeof import('@subiza/db').paymentIntents.$inferSelect,
  toPublicId: EnterprisePluginContext['deps']['shared']['toPublicId']
) {
  return {
    id: toPublicId('paymentIntent', intent.id),
    provider: intent.provider,
    kind: intent.kind,
    planTier: intent.planTier,
    billingInterval: intent.billingInterval,
    creditPack: intent.creditPack,
    amount: intent.amount,
    currency: intent.currency,
    status: intent.status,
    phoneNumberMasked: intent.phoneNumberMasked,
    network: intent.network,
    countryCode: intent.countryCode,
    authorization: intent.authorizationJson,
    failureMessage: intent.failureMessage,
    createdAt: intent.createdAt.toISOString(),
    paidAt: intent.paidAt?.toISOString() ?? null
  }
}

export function createEnterpriseBillingModule(ctx: EnterprisePluginContext) {
  const { dbClients, authPlugin, env, deps } = ctx
  const { Elysia, z } = deps
  const {
    aiCreditLedger,
    and,
    desc,
    eq,
    sql,
    users,
    withWorkspace,
    workspaceMembers,
    workspaceSubscriptions,
    workspaceUsageMonthly,
    paymentIntents
  } = deps.db
  const {
    billingCheckoutInputSchema,
    billingTopupInputSchema,
    mobileMoneyPlanCheckoutInputSchema,
    mobileMoneyTopupInputSchema,
    flexibleIdSchema,
    toPublicId,
    CLOUD_PLAN_CATALOG,
    MOBILE_MONEY_MARKETS,
    AI_CREDIT_TOPUP_PACKS,
    getMobileMoneyPlanPrice,
    getMobileMoneyTopupPrice,
    isValidUuid,
    safeParsePublicId
  } = deps.shared

  const wsParams = z.object({ workspaceId: flexibleIdSchema('workspace') })
  const intentParams = z.object({
    workspaceId: flexibleIdSchema('workspace'),
    intentId: z.string()
  })

  function resolveWorkspaceId(value: string): string | null {
    return (
      safeParsePublicId('workspace', value) ?? (isValidUuid(value) ? value.toLowerCase() : null)
    )
  }

  async function isWorkspacePlatformAdminExempt(workspaceId: string): Promise<boolean> {
    // ee/ is runtime-loaded and cannot import the server entitlement helper, so the small
    // owner/allowlist check is intentionally duplicated against the injected db module.
    const allowlist = new Set(
      (env.ADMIN_ALLOWLIST_EMAILS ?? '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    )
    if (allowlist.size === 0) return false

    const owners = await dbClients.adminDb
      .select({ email: users.email, emailVerified: users.emailVerified })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')))
      .limit(20)

    return owners.some(
      (owner) => owner.emailVerified && allowlist.has(owner.email.trim().toLowerCase())
    )
  }

  async function prepareMobileMoney(input: {
    body: { countryCode: string; network: string; phoneNumber: string; email?: string | undefined }
    user: { id: string; email?: string; name?: string }
    workspaceId: string
    kind: 'plan_subscription' | 'ai_credit_topup'
    planTier?: PaidSelfServeTier
    interval?: BillingInterval
    credits?: 500 | 1000 | 2500
  }) {
    const market = resolveMobileMoneyMarket(MOBILE_MONEY_MARKETS, input.body.countryCode)
    if (!market || !isNetworkAllowed(market, input.body.network)) {
      throw Object.assign(new Error('Unsupported mobile money country or network'), { status: 422 })
    }
    const amount =
      input.kind === 'plan_subscription'
        ? getMobileMoneyPlanPrice({
            currency: market.currency as
              | 'XOF'
              | 'XAF'
              | 'GHS'
              | 'KES'
              | 'RWF'
              | 'TZS'
              | 'UGX'
              | 'ZMW',
            tier: input.planTier ?? 'growth',
            interval: input.interval ?? 'monthly'
          })
        : getMobileMoneyTopupPrice({
            currency: market.currency as
              | 'XOF'
              | 'XAF'
              | 'GHS'
              | 'KES'
              | 'RWF'
              | 'TZS'
              | 'UGX'
              | 'ZMW',
            credits: input.credits ?? 500
          })
    const intent = await insertPaymentIntent({
      ctx,
      workspaceId: input.workspaceId,
      provider: 'flutterwave',
      kind: input.kind,
      planTier: input.kind === 'plan_subscription' ? (input.planTier ?? null) : null,
      billingInterval: input.kind === 'plan_subscription' ? (input.interval ?? 'monthly') : null,
      creditPack: input.kind === 'ai_credit_topup' ? (input.credits ?? null) : null,
      amount,
      currency: market.currency,
      customerEmail: input.body.email ?? input.user.email ?? null,
      phoneNumber: input.body.phoneNumber,
      network: input.body.network.toUpperCase(),
      countryCode: market.countryCode,
      flutterwaveChargeType: market.chargeType
    })
    const charge = await initiateMobileMoneyCharge({
      env,
      market,
      amount,
      txRef: intent.txRef,
      phoneNumber: input.body.phoneNumber,
      network: input.body.network,
      email: input.body.email ?? input.user.email ?? `${input.workspaceId}@billing.subiza.local`,
      fullName: input.user.name ?? 'Workspace owner',
      redirectUrl: `${env.PLATFORM_URL.replace(/\/$/, '')}/settings/billing?payment_intent=${encodeURIComponent(
        toPublicId('paymentIntent', intent.id)
      )}`
    })
    await dbClients.adminDb
      .update(paymentIntents)
      .set({
        status: 'requires_action',
        flutterwaveTransactionId: charge.transactionId,
        authorizationJson: charge.authorization,
        nextVerifyAt: new Date(Date.now() + 20_000),
        updatedAt: new Date()
      })
      .where(eq(paymentIntents.id, intent.id))
    ctx.jobQueue
      ?.send(
        billingJobNames.flutterwaveVerify,
        { paymentIntentId: intent.id },
        { singletonKey: `flw-verify:${intent.id}`, startAfter: 20 }
      )
      .catch(() => undefined)
    return {
      paymentIntentId: toPublicId('paymentIntent', intent.id),
      status: 'requires_action' as const,
      authorization: charge.authorization,
      message: 'Approve the mobile-money prompt on the customer phone, then check payment status.'
    }
  }

  const workspaceBillingRoutes = new Elysia({
    name: 'ee:billing-workspace',
    prefix: '/api/v1/workspaces/:workspaceId/ee/billing'
  })
    .use(authPlugin)
    .get('/', { requireAuth: true, params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const workspaceId = resolveWorkspaceId(params.workspaceId)
      if (!workspaceId) return status(404, { error: 'Workspace not found' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId,
        userId: user.id,
        requiredRole: 'admin'
      })
      if (!access) return status(403, { error: 'Admin role required' })

      const isPlatformAdminExempt = await isWorkspacePlatformAdminExempt(workspaceId)
      if (!isPlatformAdminExempt) {
        await deps.db.expireDueAiCreditLots({ dbClients, workspaceId })
        await deps.db.ensureMonthlyAiCreditGrant({ dbClients, workspaceId })
      }
      let sub = await ensureCloudSubscription(ctx, workspaceId)
      if (
        sub.billingProvider === 'flutterwave' &&
        isPaidPlanTier(sub.planTier) &&
        sub.gracePeriodEndsAt &&
        sub.gracePeriodEndsAt.getTime() < Date.now()
      ) {
        await deps.db.applyWorkspacePlanTransition({
          dbClients,
          workspaceId,
          planTier: 'free',
          billingProvider: 'none',
          status: 'expired',
          metadata: { reason: 'flutterwave_renewal_grace_expired' }
        })
        sub = await ensureCloudSubscription(ctx, workspaceId)
      }

      const [seatsRow, usageRow, ledgerRows, intentRows] = await withWorkspace(
        { db: dbClients.appDb, workspaceId },
        async (tx) => {
          const [seats] = await tx
            .select({ total: sql<number>`COUNT(*)::int` })
            .from(workspaceMembers)
            .where(eq(workspaceMembers.workspaceId, workspaceId))
          const month = new Date().toISOString().slice(0, 7)
          const [usage] = await tx
            .select()
            .from(workspaceUsageMonthly)
            .where(
              sql`${workspaceUsageMonthly.workspaceId} = ${workspaceId} AND ${workspaceUsageMonthly.month} = ${month}`
            )
            .limit(1)
          const ledger = await tx
            .select()
            .from(aiCreditLedger)
            .where(eq(aiCreditLedger.workspaceId, workspaceId))
            .orderBy(desc(aiCreditLedger.createdAt))
            .limit(30)
          const intents = await tx
            .select()
            .from(paymentIntents)
            .where(eq(paymentIntents.workspaceId, workspaceId))
            .orderBy(desc(paymentIntents.createdAt))
            .limit(20)
          return [seats, usage, ledger, intents] as const
        }
      )

      return {
        subscription: {
          id: toPublicId('subscription', sub.id),
          workspaceId: toPublicId('workspace', sub.workspaceId),
          planTier: sub.planTier,
          seatLimit: sub.seatLimit,
          seatsUsed: Number(seatsRow?.total ?? 0),
          aiCreditBalance: sub.aiCreditBalance,
          status: sub.status,
          billingProvider: sub.billingProvider,
          billingInterval: sub.billingInterval,
          polarCustomerId: sub.polarCustomerId ?? null,
          polarSubscriptionId: sub.polarSubscriptionId ?? null,
          currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
          gracePeriodEndsAt: sub.gracePeriodEndsAt?.toISOString() ?? null,
          updatedAt: sub.updatedAt.toISOString(),
          isPlatformAdminExempt
        },
        usage: {
          conversationsStarted: usageRow?.conversationsStarted ?? 0,
          overQuotaConversations: usageRow?.overQuotaConversations ?? 0,
          conversationLimit: isPlatformAdminExempt
            ? null
            : sub.planTier === 'free' || isPaidPlanTier(sub.planTier)
              ? CLOUD_PLAN_CATALOG[sub.planTier].monthlyConversationLimit
              : null
        },
        plans: Object.values(CLOUD_PLAN_CATALOG).map((plan) => ({
          tier: plan.tier,
          name: plan.name,
          monthlyUsd: plan.monthlyUsd,
          annualUsd: plan.annualUsd,
          seatLimit: plan.seatLimit,
          monthlyConversationLimit: plan.monthlyConversationLimit,
          monthlyAiCredits: plan.monthlyAiCredits
        })),
        topupPacks: AI_CREDIT_TOPUP_PACKS,
        mobileMoneyMarkets: MOBILE_MONEY_MARKETS,
        providers: {
          polarConfigured: Boolean(env.POLAR_ACCESS_TOKEN),
          flutterwaveConfigured: Boolean(env.FLUTTERWAVE_SECRET_KEY)
        },
        paymentIntents: intentRows.map((intent) => serializeIntent(intent, toPublicId)),
        ledger: ledgerRows.map((row) => ({
          id: toPublicId('aiCreditEntry', row.id),
          workspaceId: toPublicId('workspace', row.workspaceId),
          delta: row.delta,
          reason: row.reason,
          paymentIntentId: row.paymentIntentId
            ? toPublicId('paymentIntent', row.paymentIntentId)
            : null,
          creditLotId: row.creditLotId ? toPublicId('aiCreditLot', row.creditLotId) : null,
          metadata: row.metadataJson,
          createdAt: row.createdAt.toISOString()
        }))
      }
    })
    .post(
      '/checkout/polar',
      { requireAuth: true, params: wsParams, body: billingCheckoutInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & {
          user?: { id: string; email?: string }
        }
        if (!user) return status(401, { error: 'Unauthorized' })
        const workspaceId = resolveWorkspaceId(params.workspaceId)
        if (!workspaceId) return status(404, { error: 'Workspace not found' })
        if (!(await requireOwner({ ctx, workspaceId, userId: user.id }))) {
          return status(403, { error: 'Owner role required' })
        }
        if (await isWorkspacePlatformAdminExempt(workspaceId)) {
          return status(403, { error: 'This workspace is complimentary and does not use billing' })
        }
        if (!assertCheckoutRate(workspaceId, user.id))
          return status(429, { error: 'Too many checkout attempts' })
        if (await hasProviderConflict({ ctx, workspaceId, provider: 'polar' })) {
          return status(409, { error: 'This workspace already uses another billing provider' })
        }
        const productId = resolvePolarPlanProductId({
          env,
          tier: body.planTier,
          interval: body.interval
        })
        if (!env.POLAR_ACCESS_TOKEN || !productId)
          return status(503, { error: 'Polar is not configured' })
        const sub = await ensureCloudSubscription(ctx, workspaceId)
        const catalogTier = CLOUD_PLAN_CATALOG[body.planTier as PaidSelfServeTier]
        const intent = await insertPaymentIntent({
          ctx,
          workspaceId,
          provider: 'polar',
          kind: 'plan_subscription',
          planTier: body.planTier,
          billingInterval: body.interval,
          amount: body.interval === 'annual' ? catalogTier.annualUsd : catalogTier.monthlyUsd,
          currency: 'USD',
          customerEmail: user.email ?? null
        })

        if (sub.polarSubscriptionId && sub.billingProvider === 'polar') {
          const currentRank = isPaidPlanTier(sub.planTier) ? PAID_PLAN_TIER_RANK[sub.planTier] : -1
          const nextRank = PAID_PLAN_TIER_RANK[body.planTier as PaidSelfServeTier]
          const isSameTierIntervalSwitch =
            sub.planTier === body.planTier && sub.billingInterval !== body.interval
          const upgrading = nextRank > currentRank || isSameTierIntervalSwitch
          await updatePolarSubscription({
            env,
            subscriptionId: sub.polarSubscriptionId,
            productId,
            prorationBehavior: upgrading ? 'invoice' : 'next_period'
          })
          await dbClients.adminDb
            .update(workspaceSubscriptions)
            .set({
              pendingPlanTier: body.planTier,
              updatedAt: new Date()
            })
            .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
          await dbClients.adminDb
            .update(paymentIntents)
            .set({ status: upgrading ? 'requires_payment' : 'scheduled', updatedAt: new Date() })
            .where(eq(paymentIntents.id, intent.id))
          if (upgrading) {
            await ctx.deps.db.applyWorkspacePlanTransition({
              dbClients,
              workspaceId,
              planTier: body.planTier,
              billingProvider: 'polar',
              billingInterval: body.interval,
              polarCustomerId: sub.polarCustomerId,
              polarSubscriptionId: sub.polarSubscriptionId,
              currentPeriodEnd: sub.currentPeriodEnd,
              metadata: { paymentIntentId: intent.id, reason: 'polar_plan_switch' }
            })
            await ctx.deps
              .releaseOverQuotaConversations({
                dbClients,
                workspaceId,
                env: ctx.env
              })
              .catch(() => undefined)
          }
          return {
            mode: 'polar' as const,
            checkoutUrl: null,
            paymentIntentId: toPublicId('paymentIntent', intent.id)
          }
        }

        const checkout = await createPolarCheckout({
          env,
          workspaceId,
          productId,
          successUrl: `${env.PLATFORM_URL.replace(/\/$/, '')}/settings/billing?polar_checkout_id={CHECKOUT_ID}`,
          metadata: {
            paymentIntentId: intent.id,
            workspaceId,
            planTier: body.planTier,
            interval: body.interval,
            kind: 'plan_subscription'
          }
        })
        await dbClients.adminDb
          .update(paymentIntents)
          .set({ polarCheckoutId: checkout.id, updatedAt: new Date() })
          .where(eq(paymentIntents.id, intent.id))
        return {
          mode: 'polar' as const,
          checkoutUrl: checkout.url,
          paymentIntentId: toPublicId('paymentIntent', intent.id)
        }
      }
    )
    .post(
      '/credits/topup/polar',
      { requireAuth: true, params: wsParams, body: billingTopupInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & {
          user?: { id: string; email?: string }
        }
        if (!user) return status(401, { error: 'Unauthorized' })
        const workspaceId = resolveWorkspaceId(params.workspaceId)
        if (!workspaceId) return status(404, { error: 'Workspace not found' })
        if (!(await requireOwner({ ctx, workspaceId, userId: user.id }))) {
          return status(403, { error: 'Owner role required' })
        }
        if (await isWorkspacePlatformAdminExempt(workspaceId)) {
          return status(403, { error: 'This workspace is complimentary and does not use billing' })
        }
        const currentSub = await ensureCloudSubscription(ctx, workspaceId)
        if (currentSub.planTier === 'free') {
          return status(403, {
            error: 'Upgrade to Starter or higher to purchase and use Managed AI credits.'
          })
        }
        if (!assertCheckoutRate(workspaceId, user.id))
          return status(429, { error: 'Too many checkout attempts' })
        const productId = resolvePolarCreditProductId({ env, credits: body.credits })
        if (!env.POLAR_ACCESS_TOKEN || !productId)
          return status(503, { error: 'Polar credit top-ups are not configured' })
        const pack = AI_CREDIT_TOPUP_PACKS.find((item) => item.credits === body.credits)
        const intent = await insertPaymentIntent({
          ctx,
          workspaceId,
          provider: 'polar',
          kind: 'ai_credit_topup',
          creditPack: body.credits,
          amount: pack?.priceUsd ?? 0,
          currency: 'USD',
          customerEmail: user.email ?? null
        })
        const checkout = await createPolarCheckout({
          env,
          workspaceId,
          productId,
          successUrl: `${env.PLATFORM_URL.replace(/\/$/, '')}/settings/billing?polar_checkout_id={CHECKOUT_ID}`,
          metadata: {
            paymentIntentId: intent.id,
            workspaceId,
            credits: String(body.credits),
            kind: 'ai_credit_topup'
          }
        })
        await dbClients.adminDb
          .update(paymentIntents)
          .set({ polarCheckoutId: checkout.id, updatedAt: new Date() })
          .where(eq(paymentIntents.id, intent.id))
        return {
          mode: 'polar' as const,
          checkoutUrl: checkout.url,
          paymentIntentId: toPublicId('paymentIntent', intent.id)
        }
      }
    )
    .post(
      '/checkout/mobile-money',
      { requireAuth: true, params: wsParams, body: mobileMoneyPlanCheckoutInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & {
          user?: { id: string; email?: string; name?: string }
        }
        if (!user) return status(401, { error: 'Unauthorized' })
        const workspaceId = resolveWorkspaceId(params.workspaceId)
        if (!workspaceId) return status(404, { error: 'Workspace not found' })
        if (!(await requireOwner({ ctx, workspaceId, userId: user.id }))) {
          return status(403, { error: 'Owner role required' })
        }
        if (await isWorkspacePlatformAdminExempt(workspaceId)) {
          return status(403, { error: 'This workspace is complimentary and does not use billing' })
        }
        if (!assertCheckoutRate(workspaceId, user.id))
          return status(429, { error: 'Too many checkout attempts' })
        if (await hasProviderConflict({ ctx, workspaceId, provider: 'flutterwave' })) {
          return status(409, { error: 'This workspace already uses another billing provider' })
        }
        if (!env.FLUTTERWAVE_SECRET_KEY)
          return status(503, { error: 'Flutterwave is not configured' })
        try {
          return await prepareMobileMoney({
            body,
            user,
            workspaceId,
            kind: 'plan_subscription',
            planTier: body.planTier,
            interval: body.interval
          })
        } catch (error) {
          const code = (error as { status?: number }).status
          if (code === 422) return status(422, { error: (error as Error).message })
          throw error
        }
      }
    )
    .post(
      '/credits/topup/mobile-money',
      { requireAuth: true, params: wsParams, body: mobileMoneyTopupInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & {
          user?: { id: string; email?: string; name?: string }
        }
        if (!user) return status(401, { error: 'Unauthorized' })
        const workspaceId = resolveWorkspaceId(params.workspaceId)
        if (!workspaceId) return status(404, { error: 'Workspace not found' })
        if (!(await requireOwner({ ctx, workspaceId, userId: user.id }))) {
          return status(403, { error: 'Owner role required' })
        }
        if (await isWorkspacePlatformAdminExempt(workspaceId)) {
          return status(403, { error: 'This workspace is complimentary and does not use billing' })
        }
        const currentSub = await ensureCloudSubscription(ctx, workspaceId)
        if (currentSub.planTier === 'free') {
          return status(403, {
            error: 'Upgrade to Starter or higher to purchase and use Managed AI credits.'
          })
        }
        if (!assertCheckoutRate(workspaceId, user.id))
          return status(429, { error: 'Too many checkout attempts' })
        if (!env.FLUTTERWAVE_SECRET_KEY)
          return status(503, { error: 'Flutterwave is not configured' })
        try {
          return await prepareMobileMoney({
            body,
            user,
            workspaceId,
            kind: 'ai_credit_topup',
            credits: body.credits
          })
        } catch (error) {
          const code = (error as { status?: number }).status
          if (code === 422) return status(422, { error: (error as Error).message })
          throw error
        }
      }
    )
    .post(
      '/payment-intents/:intentId/verify',
      { requireAuth: true, params: intentParams },
      async (context) => {
        const { params, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        const workspaceId = resolveWorkspaceId(params.workspaceId)
        const intentUuid =
          safeParsePublicId('paymentIntent', params.intentId) ??
          (isValidUuid(params.intentId) ? params.intentId : null)
        if (!workspaceId || !intentUuid) return status(404, { error: 'Payment intent not found' })
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })
        const [intent] = await dbClients.adminDb
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.id, intentUuid))
          .limit(1)
        if (!intent || intent.workspaceId !== workspaceId)
          return status(404, { error: 'Payment intent not found' })
        if (intent.provider === 'flutterwave') {
          const updated = await reconcileFlutterwaveIntent({ ctx, intent })
          return serializeIntent(updated, toPublicId)
        }
        return serializeIntent(intent, toPublicId)
      }
    )
    .post('/portal', { requireAuth: true, params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const workspaceId = resolveWorkspaceId(params.workspaceId)
      if (!workspaceId) return status(404, { error: 'Workspace not found' })
      if (!(await requireOwner({ ctx, workspaceId, userId: user.id }))) {
        return status(403, { error: 'Owner role required' })
      }
      if (await isWorkspacePlatformAdminExempt(workspaceId)) {
        return status(403, { error: 'This workspace is complimentary and does not use billing' })
      }
      if (!env.POLAR_ACCESS_TOKEN) return status(503, { error: 'Polar is not configured' })
      const session = await createPolarCustomerSession({ env, workspaceId })
      if (!session.customerPortalUrl)
        return status(502, { error: 'Polar did not return a customer portal URL' })
      return { url: session.customerPortalUrl }
    })

  const webhookRoute = new Elysia({ name: 'ee:billing-polar-webhook' }).post(
    '/api/v1/ee/billing/webhook/polar',
    async ({ request, status }) => {
      const rawBody = await request.text()
      if (!env.POLAR_WEBHOOK_SECRET)
        return status(503, { error: 'POLAR_WEBHOOK_SECRET is not configured' })
      const valid = verifyPolarWebhookSignature({
        payload: rawBody,
        webhookId: request.headers.get('webhook-id'),
        timestamp: request.headers.get('webhook-timestamp'),
        signatureHeader: request.headers.get('webhook-signature'),
        secret: env.POLAR_WEBHOOK_SECRET
      })
      if (!valid) return status(400, { error: 'Invalid Polar webhook signature' })

      let event: Record<string, unknown>
      try {
        event = JSON.parse(rawBody) as Record<string, unknown>
      } catch {
        return status(400, { error: 'Invalid JSON payload' })
      }
      const eventId =
        request.headers.get('webhook-id') ?? createHash('sha256').update(rawBody).digest('hex')
      const eventType = String(event.type ?? '')
      const data = (event.data ?? {}) as Record<string, unknown>
      const {
        paymentEvents,
        paymentIntents: intentsTable,
        workspaceSubscriptions: subsTable
      } = deps.db
      const { generateUuidV7 } = deps.shared

      const inserted = await dbClients.adminDb
        .insert(paymentEvents)
        .values({
          id: generateUuidV7(),
          provider: 'polar',
          externalEventId: eventId,
          eventType,
          payloadJson: { event }
        })
        .onConflictDoNothing()
        .returning({ id: paymentEvents.id })
      if (!inserted[0]) return { received: true, duplicate: true }

      const intentId = findStringDeep(data, [
        'paymentIntentId',
        'payment_intent_id',
        'paymentIntentID'
      ])
      const checkoutId = findStringDeep(data, ['checkout_id', 'checkoutId'])
      const productId = findStringDeep(data, ['product_id', 'productId'])
      const workspaceFromEvent = findStringDeep(data, [
        'workspaceId',
        'external_customer_id',
        'externalCustomerId'
      ])
      let intent = null as null | typeof intentsTable.$inferSelect
      if (intentId && isValidUuid(intentId)) {
        intent =
          (
            await dbClients.adminDb
              .select()
              .from(intentsTable)
              .where(eq(intentsTable.id, intentId))
              .limit(1)
          )[0] ?? null
      }
      if (!intent && checkoutId) {
        intent =
          (
            await dbClients.adminDb
              .select()
              .from(intentsTable)
              .where(eq(intentsTable.polarCheckoutId, checkoutId))
              .limit(1)
          )[0] ?? null
      }

      const polarSubscriptionId = eventType.startsWith('subscription.')
        ? findStringDeep(data, ['id'])
        : findStringDeep(data, ['subscription_id', 'subscriptionId'])
      const polarCustomerId = findStringDeep(data, ['customer_id', 'customerId'])
      const polarPeriodEnd = parsePolarDate(
        findStringDeep(data, ['current_period_end', 'currentPeriodEnd', 'ends_at', 'endsAt'])
      )

      const subscriptionState = findStringDeep(data, ['status'])
      if (
        (eventType === 'order.paid' ||
          eventType === 'subscription.active' ||
          (eventType === 'customer.state_changed' &&
            (subscriptionState === 'active' || subscriptionState === 'paid'))) &&
        intent
      ) {
        if (eventType === 'order.paid' && intent.status === 'succeeded') {
          // Polar can reuse checkout metadata on renewal orders; create a renewal intent so periodEnd updates.
          const interval = intent.billingInterval === 'annual' ? 'annual' : 'monthly'
          const [existingSub] = await dbClients.adminDb
            .select()
            .from(subsTable)
            .where(eq(subsTable.workspaceId, intent.workspaceId))
            .limit(1)
          const renewalEnd = polarPeriodEnd ?? addDays(new Date(), interval === 'annual' ? 365 : 30)
          if (intent.kind === 'plan_subscription' && isPaidPlanTier(intent.planTier)) {
            await deps.db.applyWorkspacePlanTransition({
              dbClients,
              workspaceId: intent.workspaceId,
              planTier: intent.planTier,
              billingProvider: 'polar',
              billingInterval: interval,
              polarCustomerId: polarCustomerId ?? existingSub?.polarCustomerId ?? undefined,
              polarSubscriptionId:
                polarSubscriptionId ?? existingSub?.polarSubscriptionId ?? undefined,
              currentPeriodEnd: renewalEnd,
              metadata: { reason: 'polar_order_renewal', externalEventId: eventId }
            })
          }
        } else {
          await fulfillPaymentIntent({
            ctx,
            intentId: intent.id,
            polarCustomerId,
            polarSubscriptionId,
            currentPeriodEnd: polarPeriodEnd
          })
        }
      }

      if (eventType === 'subscription.updated' && polarSubscriptionId && productId) {
        const [sub] = await dbClients.adminDb
          .select()
          .from(subsTable)
          .where(eq(subsTable.polarSubscriptionId, polarSubscriptionId))
          .limit(1)
        const description = describePolarProduct({ env, productId })
        if (sub && description?.kind === 'plan') {
          const isScheduledDowngrade =
            Boolean(sub.pendingPlanTier) && description.planTier === sub.pendingPlanTier
          const isUpgradeOrIntervalChange =
            description.planTier !== sub.planTier || description.interval !== sub.billingInterval
          if (isScheduledDowngrade || isUpgradeOrIntervalChange) {
            await deps.db.applyWorkspacePlanTransition({
              dbClients,
              workspaceId: sub.workspaceId,
              planTier: description.planTier,
              billingProvider: 'polar',
              billingInterval: description.interval,
              polarCustomerId: polarCustomerId ?? sub.polarCustomerId,
              polarSubscriptionId,
              currentPeriodEnd: polarPeriodEnd ?? sub.currentPeriodEnd,
              metadata: {
                reason: isScheduledDowngrade
                  ? 'polar_scheduled_downgrade_applied'
                  : 'polar_subscription_updated'
              }
            })
            await ctx.deps
              .releaseOverQuotaConversations({
                dbClients,
                workspaceId: sub.workspaceId,
                env: ctx.env
              })
              .catch(() => undefined)
          }
        }
      }

      if (eventType === 'subscription.canceled' || eventType === 'subscription.revoked') {
        const subscriptionId = findStringDeep(data, ['subscription_id', 'subscriptionId', 'id'])
        if (subscriptionId) {
          const [sub] = await dbClients.adminDb
            .select()
            .from(subsTable)
            .where(eq(subsTable.polarSubscriptionId, subscriptionId))
            .limit(1)
          if (sub) {
            const periodStillActive =
              eventType === 'subscription.canceled' &&
              sub.currentPeriodEnd !== null &&
              sub.currentPeriodEnd.getTime() > Date.now()
            if (periodStillActive) {
              await dbClients.adminDb
                .update(subsTable)
                .set({
                  status: 'canceled',
                  pendingPlanTier: 'free',
                  currentPeriodEnd: polarPeriodEnd ?? sub.currentPeriodEnd,
                  updatedAt: new Date()
                })
                .where(eq(subsTable.workspaceId, sub.workspaceId))
            } else {
              await deps.db.applyWorkspacePlanTransition({
                dbClients,
                workspaceId: sub.workspaceId,
                planTier: 'free',
                billingProvider: 'none',
                polarCustomerId: sub.polarCustomerId,
                polarSubscriptionId: null,
                status: 'canceled',
                metadata: { reason: eventType }
              })
            }
          }
        }
      }

      // Metadata normally resolves the local intent. Product IDs are a safe fallback for Polar
      // payloads where nested metadata is absent, but amounts remain server-catalog values.
      if (!intent && workspaceFromEvent && productId && eventType === 'order.paid') {
        const description = describePolarProduct({ env, productId })
        const workspaceId = resolveWorkspaceUuid(deps.shared, workspaceFromEvent)
        if (workspaceId && description?.kind === 'topup') {
          const synthetic = await insertPaymentIntent({
            ctx,
            workspaceId,
            provider: 'polar',
            kind: 'ai_credit_topup',
            creditPack: description.credits,
            amount: 0,
            currency: 'USD'
          })
          await fulfillPaymentIntent({ ctx, intentId: synthetic.id })
        } else if (workspaceId && description?.kind === 'plan') {
          const [existingSub] = await dbClients.adminDb
            .select()
            .from(subsTable)
            .where(eq(subsTable.workspaceId, workspaceId))
            .limit(1)
          const synthetic = await insertPaymentIntent({
            ctx,
            workspaceId,
            provider: 'polar',
            kind: 'plan_subscription',
            planTier: description.planTier,
            billingInterval: description.interval,
            amount: 0,
            currency: 'USD'
          })
          await fulfillPaymentIntent({
            ctx,
            intentId: synthetic.id,
            polarCustomerId: polarCustomerId ?? existingSub?.polarCustomerId ?? undefined,
            polarSubscriptionId:
              polarSubscriptionId ?? existingSub?.polarSubscriptionId ?? undefined,
            currentPeriodEnd: polarPeriodEnd ?? undefined
          })
        }
      }

      await dbClients.adminDb
        .update(paymentEvents)
        .set({
          processedAt: new Date(),
          workspaceId: intent?.workspaceId ?? null,
          paymentIntentId: intent?.id ?? null
        })
        .where(eq(paymentEvents.id, inserted[0].id))
      return { received: true }
    }
  )

  if (ctx.registerWorkers && ctx.jobQueue) {
    const jobQueue = ctx.jobQueue

    void (async () => {
      // Register workers BEFORE bootstrapping periodic jobs so pg-boss creates queues first.
      await jobQueue.work(billingJobNames.flutterwaveVerify, async (data) => {
        const job = data as { paymentIntentId?: string }
        if (!job.paymentIntentId) return
        const [intent] = await dbClients.adminDb
          .select()
          .from(paymentIntents)
          .where(eq(paymentIntents.id, job.paymentIntentId))
          .limit(1)
        if (intent?.provider === 'flutterwave') await reconcileFlutterwaveIntent({ ctx, intent })
      })

      await jobQueue.work(billingJobNames.flutterwaveSweep, async () => {
        try {
          const now = new Date()
          const due = await dbClients.adminDb
            .select()
            .from(paymentIntents)
            .where(
              sql`${paymentIntents.provider} = 'flutterwave'
                AND ${paymentIntents.status} IN ('pending', 'requires_action')
                AND (${paymentIntents.nextVerifyAt} IS NULL OR ${paymentIntents.nextVerifyAt} <= ${now})`
            )
            .limit(50)
          for (const intent of due) await reconcileFlutterwaveIntent({ ctx, intent })
        } finally {
          // pg-boss startAfter is in seconds (not milliseconds).
          await jobQueue
            .send(
              billingJobNames.flutterwaveSweep,
              {},
              { singletonKey: `flw-sweep:${Math.floor(Date.now() / 60_000)}`, startAfter: 60 }
            )
            .catch(() => undefined)
        }
      })

      await jobQueue.work(billingJobNames.renewalSweep, async () => {
        try {
          const now = new Date()
          const soon = addDays(now, 7)

          // Monthly grant + expiry sweep for all active paid subscriptions (including annual plans).
          const activePaid = await dbClients.adminDb
            .select({ workspaceId: workspaceSubscriptions.workspaceId })
            .from(workspaceSubscriptions)
            .where(
              sql`${workspaceSubscriptions.planTier} IN ('starter', 'growth', 'scale')
                AND ${workspaceSubscriptions.status} IN ('active', 'canceled')`
            )
            .limit(500)
          for (const sub of activePaid) {
            await deps.db
              .ensureMonthlyAiCreditGrant({ dbClients, workspaceId: sub.workspaceId, now })
              .catch(() => undefined)
            await deps.db
              .expireDueAiCreditLots({ dbClients, workspaceId: sub.workspaceId, now })
              .catch(() => undefined)
          }

          // Downgrade canceled Polar subscriptions once their paid period has elapsed.
          const canceledExpired = await dbClients.adminDb
            .select()
            .from(workspaceSubscriptions)
            .where(
              sql`${workspaceSubscriptions.billingProvider} = 'polar'
                AND ${workspaceSubscriptions.status} = 'canceled'
                AND ${workspaceSubscriptions.planTier} IN ('starter', 'growth', 'scale')
                AND ${workspaceSubscriptions.currentPeriodEnd} IS NOT NULL
                AND ${workspaceSubscriptions.currentPeriodEnd} < ${now}`
            )
            .limit(100)
          for (const sub of canceledExpired) {
            await deps.db.applyWorkspacePlanTransition({
              dbClients,
              workspaceId: sub.workspaceId,
              planTier: 'free',
              billingProvider: 'none',
              polarCustomerId: sub.polarCustomerId,
              polarSubscriptionId: null,
              status: 'canceled',
              metadata: { reason: 'polar_canceled_period_expired' }
            })
          }

          const graceExpired = await dbClients.adminDb
            .select()
            .from(workspaceSubscriptions)
            .where(
              sql`${workspaceSubscriptions.billingProvider} = 'flutterwave'
                AND ${workspaceSubscriptions.planTier} IN ('starter', 'growth', 'scale')
                AND ${workspaceSubscriptions.gracePeriodEndsAt} IS NOT NULL
                AND ${workspaceSubscriptions.gracePeriodEndsAt} < ${now}`
            )
            .limit(100)
          for (const sub of graceExpired) {
            await deps.db.applyWorkspacePlanTransition({
              dbClients,
              workspaceId: sub.workspaceId,
              planTier: 'free',
              billingProvider: 'none',
              status: 'expired',
              metadata: { reason: 'flutterwave_renewal_grace_expired' }
            })
          }

          // Subscription metadata records reminder keys, making email notification idempotent
          // across pg-boss retries and overlapping worker replicas.
          const renewing = await dbClients.adminDb
            .select()
            .from(workspaceSubscriptions)
            .where(
              sql`${workspaceSubscriptions.billingProvider} = 'flutterwave'
                AND ${workspaceSubscriptions.planTier} IN ('starter', 'growth', 'scale')
                AND ${workspaceSubscriptions.currentPeriodEnd} IS NOT NULL
                AND ${workspaceSubscriptions.currentPeriodEnd} > ${now}
                AND ${workspaceSubscriptions.currentPeriodEnd} <= ${soon}`
            )
            .limit(100)
          for (const sub of renewing) {
            if (!sub.currentPeriodEnd) continue
            const daysLeft = Math.ceil(
              (sub.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000
            )
            const threshold = daysLeft <= 1 ? 1 : daysLeft <= 3 ? 3 : 7
            const raw = sub.metadataJson.renewalReminderSent
            const sent =
              raw && typeof raw === 'object' && !Array.isArray(raw)
                ? (raw as Record<string, unknown>)
                : {}
            const reminderKey = `${sub.currentPeriodEnd.toISOString()}:${threshold}`
            if (sent[reminderKey]) continue
            const [owner] = await dbClients.adminDb
              .select({ email: users.email })
              .from(workspaceMembers)
              .innerJoin(users, eq(workspaceMembers.userId, users.id))
              .where(
                sql`${workspaceMembers.workspaceId} = ${sub.workspaceId} AND ${workspaceMembers.role} = 'owner'`
              )
              .limit(1)
            if (owner?.email) {
              const planName =
                sub.planTier === 'starter'
                  ? 'Starter'
                  : sub.planTier === 'scale'
                    ? 'Scale'
                    : 'Growth'
              const plural = daysLeft === 1 ? '' : 's'
              await deps.sendSystemEmail({
                env,
                logger: ctx.logger,
                to: owner.email,
                subject: `Your Subiza ${planName} subscription renews in ${daysLeft} day${plural}`,
                html: `<p>Your Subiza ${planName} subscription ends in ${daysLeft} day${plural}.</p><p>Renew it from Settings &gt; Billing to avoid interruption. Mobile-money subscriptions do not renew automatically.</p>`,
                text: `Your Subiza ${planName} subscription ends in ${daysLeft} day${plural}. Renew it from Settings > Billing to avoid interruption.`,
                devLogContext: { workspaceId: sub.workspaceId, daysLeft, planTier: sub.planTier }
              })
            }
            await dbClients.adminDb
              .update(workspaceSubscriptions)
              .set({
                metadataJson: {
                  ...sub.metadataJson,
                  renewalReminderSent: { ...sent, [reminderKey]: now.toISOString() }
                },
                updatedAt: now
              })
              .where(eq(workspaceSubscriptions.id, sub.id))
          }
        } finally {
          // pg-boss startAfter is in seconds (3600 = 1 hour).
          await jobQueue
            .send(
              billingJobNames.renewalSweep,
              {},
              {
                singletonKey: `renewal-sweep:${Math.floor(Date.now() / 3_600_000)}`,
                startAfter: 3600
              }
            )
            .catch(() => undefined)
        }
      })

      await jobQueue
        .send(billingJobNames.flutterwaveSweep, {}, { singletonKey: 'flw-sweep:bootstrap' })
        .catch(() => undefined)
      await jobQueue
        .send(billingJobNames.renewalSweep, {}, { singletonKey: 'renewal-sweep:bootstrap' })
        .catch(() => undefined)
    })().catch((error) => {
      ctx.logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'Failed to register billing workers'
      )
    })
  }

  return new Elysia({ name: 'ee:billing' }).use(workspaceBillingRoutes).use(webhookRoute)
}
