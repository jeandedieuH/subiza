import type { BillingPlanTier } from '@subiza/shared'
import { type EnterprisePluginContext, requireEnterpriseWorkspaceRole } from '../types'
import {
  AI_CREDIT_TOPUP_PACK_CREDITS,
  AI_CREDIT_TOPUP_PACK_USD,
  BILLING_PLAN_CATALOG,
  createStripeCheckoutSession,
  createStripePortalSession,
  verifyStripeWebhookSignature
} from './stripe'

function resolveStripePriceId(
  env: EnterprisePluginContext['env'],
  tier: BillingPlanTier
): string | undefined {
  if (tier === 'starter') return env.STRIPE_PRICE_STARTER
  if (tier === 'pro') return env.STRIPE_PRICE_PRO
  if (tier === 'enterprise') return env.STRIPE_PRICE_ENTERPRISE
  return undefined
}

async function ensureSubscriptionRow(ctx: EnterprisePluginContext, workspaceId: string) {
  const { eq, withWorkspace, workspaces, workspaceSubscriptions } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared

  return withWorkspace({ db: ctx.dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
      .limit(1)
    if (existing) return existing

    const [ws] = await tx
      .select({ planTier: workspaces.planTier })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    const initialTier: BillingPlanTier =
      ws?.planTier === 'starter' || ws?.planTier === 'pro' || ws?.planTier === 'enterprise'
        ? ws.planTier
        : 'free'
    const spec = BILLING_PLAN_CATALOG[initialTier]

    const [created] = await tx
      .insert(workspaceSubscriptions)
      .values({
        id: generateUuidV7(),
        workspaceId,
        planTier: initialTier,
        seatLimit: spec.seatLimit,
        aiCreditBalance: spec.monthlyAiCredits,
        status: 'active'
      })
      .onConflictDoNothing()
      .returning()

    if (created) return created
    const [refetched] = await tx
      .select()
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
      .limit(1)
    if (!refetched) throw new Error('Failed to load workspace subscription')
    return refetched
  })
}

export async function applyPlanTransition({
  ctx,
  workspaceId,
  planTier,
  seatLimit,
  stripeCustomerId,
  stripeSubscriptionId,
  stripeInvoiceId,
  currentPeriodEnd,
  grantMonthlyCredits
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  planTier: BillingPlanTier
  seatLimit?: number
  stripeCustomerId?: string | null
  stripeSubscriptionId?: string | null
  stripeInvoiceId?: string | null
  currentPeriodEnd?: Date | null
  grantMonthlyCredits: boolean
}) {
  const { aiCreditLedger, and, eq, sql, workspaces, workspaceSubscriptions } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared
  const spec = BILLING_PLAN_CATALOG[planTier]
  const resolvedSeatLimit = seatLimit ?? spec.seatLimit

  return ctx.dbClients.adminDb.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
      .limit(1)

    let duplicateInvoice = false
    if (stripeInvoiceId) {
      const [inv] = await tx
        .select({ id: aiCreditLedger.id })
        .from(aiCreditLedger)
        .where(
          and(
            eq(aiCreditLedger.workspaceId, workspaceId),
            eq(aiCreditLedger.stripeInvoiceId, stripeInvoiceId)
          )
        )
        .limit(1)
      if (inv) duplicateInvoice = true
    }

    const creditDelta = grantMonthlyCredits && !duplicateInvoice ? spec.monthlyAiCredits : 0

    if (existing) {
      await tx
        .update(workspaceSubscriptions)
        .set({
          planTier,
          seatLimit: resolvedSeatLimit,
          ...(stripeCustomerId !== undefined ? { stripeCustomerId } : {}),
          ...(stripeSubscriptionId !== undefined ? { stripeSubscriptionId } : {}),
          ...(currentPeriodEnd !== undefined ? { currentPeriodEnd } : {}),
          status: 'active',
          aiCreditBalance:
            creditDelta > 0
              ? sql`${workspaceSubscriptions.aiCreditBalance} + ${creditDelta}`
              : existing.aiCreditBalance,
          updatedAt: new Date()
        })
        .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    } else {
      await tx.insert(workspaceSubscriptions).values({
        id: generateUuidV7(),
        workspaceId,
        planTier,
        seatLimit: resolvedSeatLimit,
        stripeCustomerId: stripeCustomerId ?? null,
        stripeSubscriptionId: stripeSubscriptionId ?? null,
        currentPeriodEnd: currentPeriodEnd ?? null,
        aiCreditBalance: creditDelta,
        status: 'active'
      })
    }

    await tx
      .update(workspaces)
      .set({ planTier, updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId))

    if (creditDelta > 0) {
      await tx.insert(aiCreditLedger).values({
        id: generateUuidV7(),
        workspaceId,
        delta: creditDelta,
        reason: 'monthly_grant',
        stripeInvoiceId: stripeInvoiceId ?? null,
        metadataJson: { planTier }
      })
    }
  })
}

export async function applyCreditTopup({
  ctx,
  workspaceId,
  credits,
  stripeInvoiceId
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  credits: number
  stripeInvoiceId?: string | null
}) {
  if (credits <= 0) return
  const { aiCreditLedger, and, eq, sql, workspaceSubscriptions } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared

  await ctx.dbClients.adminDb.transaction(async (tx) => {
    if (stripeInvoiceId) {
      const [inv] = await tx
        .select({ id: aiCreditLedger.id })
        .from(aiCreditLedger)
        .where(
          and(
            eq(aiCreditLedger.workspaceId, workspaceId),
            eq(aiCreditLedger.stripeInvoiceId, stripeInvoiceId)
          )
        )
        .limit(1)
      if (inv) return
    }

    await tx
      .insert(workspaceSubscriptions)
      .values({
        id: generateUuidV7(),
        workspaceId,
        planTier: 'free',
        seatLimit: BILLING_PLAN_CATALOG.free.seatLimit,
        aiCreditBalance: credits,
        status: 'active'
      })
      .onConflictDoUpdate({
        target: workspaceSubscriptions.workspaceId,
        set: {
          aiCreditBalance: sql`${workspaceSubscriptions.aiCreditBalance} + ${credits}`,
          updatedAt: new Date()
        }
      })

    await tx.insert(aiCreditLedger).values({
      id: generateUuidV7(),
      workspaceId,
      delta: credits,
      reason: 'topup',
      stripeInvoiceId: stripeInvoiceId ?? null,
      metadataJson: { credits }
    })
  })
}

export function createEnterpriseBillingModule(ctx: EnterprisePluginContext) {
  const { dbClients, authPlugin, env, deps } = ctx
  const { Elysia, z } = deps
  const { aiCreditLedger, desc, eq, sql, withWorkspace, workspaceMembers, workspaceSubscriptions } =
    deps.db
  const { billingCheckoutInputSchema, billingTopupInputSchema, flexibleIdSchema, toPublicId } =
    deps.shared

  const wsParams = z.object({ workspaceId: flexibleIdSchema('workspace') })

  const workspaceBillingRoutes = new Elysia({
    name: 'ee:billing-workspace',
    prefix: '/api/v1/workspaces/:workspaceId/ee/billing'
  })
    .use(authPlugin)
    .get('/', { params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'admin'
      })
      if (!access) return status(403, { error: 'Admin role required' })

      const sub = await ensureSubscriptionRow(ctx, params.workspaceId)
      const [seatsRow, ledgerRows] = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        async (tx) => {
          const [seats] = await tx
            .select({ total: sql<number>`COUNT(*)::int` })
            .from(workspaceMembers)
            .where(eq(workspaceMembers.workspaceId, params.workspaceId))
          const ledger = await tx
            .select()
            .from(aiCreditLedger)
            .where(eq(aiCreditLedger.workspaceId, params.workspaceId))
            .orderBy(desc(aiCreditLedger.createdAt))
            .limit(30)
          return [seats, ledger] as const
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
          stripeCustomerId: sub.stripeCustomerId ?? null,
          stripeSubscriptionId: sub.stripeSubscriptionId ?? null,
          currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
          updatedAt: sub.updatedAt.toISOString()
        },
        plans: Object.values(BILLING_PLAN_CATALOG),
        topupPack: {
          credits: AI_CREDIT_TOPUP_PACK_CREDITS,
          priceUsd: AI_CREDIT_TOPUP_PACK_USD
        },
        stripeConfigured: Boolean(env.STRIPE_SECRET_KEY),
        ledger: ledgerRows.map((entry) => ({
          id: toPublicId('aiCreditEntry', entry.id),
          workspaceId: toPublicId('workspace', entry.workspaceId),
          delta: entry.delta,
          reason: entry.reason,
          stripeInvoiceId: entry.stripeInvoiceId ?? null,
          metadata: entry.metadataJson ?? {},
          createdAt: entry.createdAt.toISOString()
        }))
      }
    })
    .post('/checkout', { params: wsParams, body: billingCheckoutInputSchema }, async (context) => {
      const { params, body, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'owner'
      })
      if (!access) return status(403, { error: 'Owner role required for billing changes' })

      const sub = await ensureSubscriptionRow(ctx, params.workspaceId)
      const priceId = resolveStripePriceId(env, body.planTier)
      const seatCount = body.seatCount ?? BILLING_PLAN_CATALOG[body.planTier].seatLimit

      if (env.STRIPE_SECRET_KEY && priceId) {
        const base = env.PLATFORM_URL.replace(/\/$/, '')
        const session = await createStripeCheckoutSession({
          secretKey: env.STRIPE_SECRET_KEY,
          priceId,
          quantity: seatCount,
          mode: 'subscription',
          successUrl: `${base}/settings/billing?checkout=success`,
          cancelUrl: `${base}/settings/billing?checkout=cancelled`,
          customerId: sub.stripeCustomerId,
          metadata: {
            workspaceId: params.workspaceId,
            planTier: body.planTier,
            seatCount: String(seatCount),
            kind: 'plan_upgrade'
          }
        })
        return { mode: 'stripe' as const, checkoutUrl: session.url }
      }

      if (env.NODE_ENV === 'production' && body.planTier !== 'free') {
        return status(503, { error: 'Stripe billing is not configured on this server' })
      }

      await applyPlanTransition({
        ctx,
        workspaceId: params.workspaceId,
        planTier: body.planTier,
        seatLimit: seatCount,
        grantMonthlyCredits: true
      })
      return { mode: 'direct' as const, checkoutUrl: null }
    })
    .post('/portal', { params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'owner'
      })
      if (!access) return status(403, { error: 'Owner role required' })

      const sub = await ensureSubscriptionRow(ctx, params.workspaceId)
      if (!env.STRIPE_SECRET_KEY || !sub.stripeCustomerId) {
        return status(400, { error: 'Stripe customer portal is unavailable for this workspace' })
      }
      const portal = await createStripePortalSession({
        secretKey: env.STRIPE_SECRET_KEY,
        customerId: sub.stripeCustomerId,
        returnUrl: `${env.PLATFORM_URL.replace(/\/$/, '')}/settings/billing`
      })
      return { url: portal.url }
    })
    .post(
      '/credits/topup',
      { params: wsParams, body: billingTopupInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'owner'
        })
        if (!access) return status(403, { error: 'Owner role required' })

        const sub = await ensureSubscriptionRow(ctx, params.workspaceId)
        const credits = body.packs * AI_CREDIT_TOPUP_PACK_CREDITS

        if (env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_AI_CREDITS_1000) {
          const base = env.PLATFORM_URL.replace(/\/$/, '')
          const session = await createStripeCheckoutSession({
            secretKey: env.STRIPE_SECRET_KEY,
            priceId: env.STRIPE_PRICE_AI_CREDITS_1000,
            quantity: body.packs,
            mode: 'payment',
            successUrl: `${base}/settings/billing?topup=success`,
            cancelUrl: `${base}/settings/billing?topup=cancelled`,
            customerId: sub.stripeCustomerId,
            metadata: {
              workspaceId: params.workspaceId,
              credits: String(credits),
              kind: 'ai_credit_topup'
            }
          })
          return { mode: 'stripe' as const, checkoutUrl: session.url }
        }

        if (env.NODE_ENV === 'production') {
          return status(503, { error: 'Stripe billing is not configured on this server' })
        }

        await applyCreditTopup({
          ctx,
          workspaceId: params.workspaceId,
          credits
        })
        return { mode: 'direct' as const, checkoutUrl: null, creditsAdded: credits }
      }
    )

  const webhookRoute = new Elysia({ name: 'ee:billing-webhook' }).post(
    '/api/v1/ee/billing/webhook',
    async ({ request, status }) => {
      const rawBody = await request.text()
      const sigHeader = request.headers.get('stripe-signature')
      if (env.STRIPE_WEBHOOK_SECRET) {
        const valid = verifyStripeWebhookSignature({
          payload: rawBody,
          signatureHeader: sigHeader,
          webhookSecret: env.STRIPE_WEBHOOK_SECRET
        })
        if (!valid) return status(400, { error: 'Invalid Stripe signature' })
      } else if (env.NODE_ENV === 'production') {
        return status(503, { error: 'STRIPE_WEBHOOK_SECRET is not configured' })
      }

      let event: {
        type: string
        data: { object: Record<string, unknown> }
      }
      try {
        event = JSON.parse(rawBody) as typeof event
      } catch {
        return status(400, { error: 'Invalid JSON payload' })
      }

      const obj = event.data?.object ?? {}
      const metadata = (obj.metadata as Record<string, string> | undefined) ?? {}

      if (event.type === 'checkout.session.completed') {
        const workspaceId = metadata.workspaceId
        if (workspaceId) {
          if (metadata.kind === 'ai_credit_topup') {
            const credits = Number(metadata.credits ?? AI_CREDIT_TOPUP_PACK_CREDITS)
            await applyCreditTopup({
              ctx,
              workspaceId,
              credits: Number.isFinite(credits) ? credits : AI_CREDIT_TOPUP_PACK_CREDITS,
              stripeInvoiceId: typeof obj.invoice === 'string' ? obj.invoice : String(obj.id ?? '')
            })
          } else {
            const tier = (metadata.planTier as BillingPlanTier | undefined) ?? 'starter'
            const seatCount = metadata.seatCount ? Number(metadata.seatCount) : undefined
            await applyPlanTransition({
              ctx,
              workspaceId,
              planTier: tier,
              ...(seatCount ? { seatLimit: seatCount } : {}),
              stripeCustomerId: typeof obj.customer === 'string' ? obj.customer : null,
              stripeSubscriptionId: typeof obj.subscription === 'string' ? obj.subscription : null,
              stripeInvoiceId: typeof obj.invoice === 'string' ? obj.invoice : null,
              grantMonthlyCredits: true
            })
          }
        }
      } else if (event.type === 'customer.subscription.deleted') {
        const customerId = typeof obj.customer === 'string' ? obj.customer : null
        if (customerId) {
          const [sub] = await dbClients.adminDb
            .select({ workspaceId: workspaceSubscriptions.workspaceId })
            .from(workspaceSubscriptions)
            .where(eq(workspaceSubscriptions.stripeCustomerId, customerId))
            .limit(1)
          if (sub) {
            await applyPlanTransition({
              ctx,
              workspaceId: sub.workspaceId,
              planTier: 'free',
              stripeSubscriptionId: null,
              grantMonthlyCredits: false
            })
          }
        }
      } else if (event.type === 'invoice.paid') {
        const customerId = typeof obj.customer === 'string' ? obj.customer : null
        const invoiceId = typeof obj.id === 'string' ? obj.id : null
        if (customerId && invoiceId) {
          const [sub] = await dbClients.adminDb
            .select()
            .from(workspaceSubscriptions)
            .where(eq(workspaceSubscriptions.stripeCustomerId, customerId))
            .limit(1)
          if (
            sub &&
            (sub.planTier === 'starter' || sub.planTier === 'pro' || sub.planTier === 'enterprise')
          ) {
            await applyPlanTransition({
              ctx,
              workspaceId: sub.workspaceId,
              planTier: sub.planTier,
              stripeInvoiceId: invoiceId,
              grantMonthlyCredits: true
            })
          }
        }
      }

      return { received: true }
    }
  )

  return new Elysia({ name: 'ee:billing' }).use(workspaceBillingRoutes).use(webhookRoute)
}
