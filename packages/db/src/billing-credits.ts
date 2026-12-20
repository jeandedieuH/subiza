import {
  CLOUD_PLAN_CATALOG,
  type CloudBillingPlanTier,
  generateUuidV7,
  resolveCloudPlanTier
} from '@subiza/shared'
import { and, eq, gt, lt, sql } from 'drizzle-orm'
import type { DbClient, DbClients, DbTransaction } from './client'
import {
  aiCreditLedger,
  aiCreditLots,
  paymentIntents,
  workspaceSubscriptions,
  workspaces
} from './schema'

type DbOrTx = DbClient | DbTransaction

export function utcMonthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7)
}

export function nextUtcMonthStart(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
}

export async function ensureWorkspaceSubscription({
  db,
  workspaceId
}: {
  db: DbOrTx
  workspaceId: string
}) {
  const [existing] = await db
    .select()
    .from(workspaceSubscriptions)
    .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    .limit(1)
  if (existing) return existing

  const free = CLOUD_PLAN_CATALOG.free
  await db
    .insert(workspaceSubscriptions)
    .values({
      id: generateUuidV7(),
      workspaceId,
      planTier: 'free',
      seatLimit: free.seatLimit,
      aiCreditBalance: 0,
      billingProvider: 'none',
      status: 'active'
    })
    .onConflictDoNothing({ target: workspaceSubscriptions.workspaceId })

  const [created] = await db
    .select()
    .from(workspaceSubscriptions)
    .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    .limit(1)
  if (!created) throw new Error('Failed to initialize workspace subscription')
  return created
}

async function adjustCachedCreditBalance({
  db,
  workspaceId,
  delta
}: {
  db: DbOrTx
  workspaceId: string
  delta: number
}) {
  await db
    .update(workspaceSubscriptions)
    .set({
      aiCreditBalance: sql`GREATEST(0, ${workspaceSubscriptions.aiCreditBalance} + ${delta})`,
      updatedAt: new Date()
    })
    .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
}

export async function grantAiCreditLot({
  db,
  workspaceId,
  credits,
  sourceType,
  grantMonth = null,
  expiresAt = null,
  paymentIntentId = null,
  metadata = {}
}: {
  db: DbOrTx
  workspaceId: string
  credits: number
  sourceType: 'monthly_grant' | 'topup' | 'manual_grant' | 'adjustment'
  grantMonth?: string | null
  expiresAt?: Date | null
  paymentIntentId?: string | null
  metadata?: Record<string, unknown>
}): Promise<string | null> {
  if (!Number.isInteger(credits) || credits <= 0) return null
  await ensureWorkspaceSubscription({ db, workspaceId })
  const lotId = generateUuidV7()
  const inserted = await db
    .insert(aiCreditLots)
    .values({
      id: lotId,
      workspaceId,
      sourceType,
      creditsTotal: credits,
      creditsRemaining: credits,
      grantMonth,
      expiresAt,
      paymentIntentId,
      metadataJson: metadata
    })
    .onConflictDoNothing()
    .returning({ id: aiCreditLots.id })
  if (!inserted[0]) return null

  await db.insert(aiCreditLedger).values({
    id: generateUuidV7(),
    workspaceId,
    creditLotId: lotId,
    paymentIntentId,
    delta: credits,
    reason: sourceType === 'topup' ? 'topup' : sourceType,
    metadataJson: metadata
  })
  await adjustCachedCreditBalance({ db, workspaceId, delta: credits })
  return lotId
}

export async function ensureMonthlyAiCreditGrant({
  dbClients,
  workspaceId,
  now = new Date()
}: {
  dbClients: DbClients
  workspaceId: string
  now?: Date
}): Promise<void> {
  await dbClients.adminDb.transaction(async (tx) => {
    const sub = await ensureWorkspaceSubscription({ db: tx, workspaceId })
    const tier = resolveCloudPlanTier(sub.planTier)
    const credits = CLOUD_PLAN_CATALOG[tier].monthlyAiCredits
    if (credits <= 0) return
    const month = utcMonthKey(now)

    const existingRows = await tx.execute<{
      id: string
      credits_total: number
      credits_remaining: number
    }>(sql`
      SELECT id, credits_total, credits_remaining
      FROM ai_credit_lots
      WHERE workspace_id = ${workspaceId}
        AND source_type = 'monthly_grant'
        AND grant_month = ${month}
      FOR UPDATE
    `)
    const existing = existingRows.rows[0]
    if (!existing) {
      await grantAiCreditLot({
        db: tx,
        workspaceId,
        credits,
        sourceType: 'monthly_grant',
        grantMonth: month,
        expiresAt: nextUtcMonthStart(now),
        metadata: { planTier: tier, month }
      })
      return
    }

    // Mid-month plan upgrade: top up the existing monthly lot by the plan allowance delta.
    const existingTotal = Number(existing.credits_total)
    if (credits > existingTotal) {
      const delta = credits - existingTotal
      const nextRemaining = Number(existing.credits_remaining) + delta
      await tx
        .update(aiCreditLots)
        .set({
          creditsTotal: credits,
          creditsRemaining: nextRemaining,
          exhaustedAt: null,
          metadataJson: { planTier: tier, month, upgradedAt: now.toISOString() },
          updatedAt: now
        })
        .where(eq(aiCreditLots.id, existing.id))
      await tx.insert(aiCreditLedger).values({
        id: generateUuidV7(),
        workspaceId,
        creditLotId: existing.id,
        delta,
        reason: 'monthly_grant',
        metadataJson: { planTier: tier, month, upgradeDelta: true, previousTotal: existingTotal }
      })
      await adjustCachedCreditBalance({ db: tx, workspaceId, delta })
    }
  })
}

/**
 * Expires due lots and writes balancing ledger rows. This is called lazily before reads and
 * consumption, so correctness does not depend on a worker being online at exactly midnight.
 */
export async function expireDueAiCreditLots({
  dbClients,
  workspaceId,
  now = new Date()
}: {
  dbClients: DbClients
  workspaceId: string
  now?: Date
}): Promise<void> {
  await dbClients.adminDb.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(aiCreditLots)
      .where(
        and(
          eq(aiCreditLots.workspaceId, workspaceId),
          gt(aiCreditLots.creditsRemaining, 0),
          lt(aiCreditLots.expiresAt, now)
        )
      )
    for (const lot of due) {
      const expired = lot.creditsRemaining
      const updated = await tx
        .update(aiCreditLots)
        .set({ creditsRemaining: 0, exhaustedAt: now, updatedAt: now })
        .where(and(eq(aiCreditLots.id, lot.id), eq(aiCreditLots.creditsRemaining, expired)))
        .returning({ id: aiCreditLots.id })
      if (!updated[0]) continue
      await tx.insert(aiCreditLedger).values({
        id: generateUuidV7(),
        workspaceId,
        creditLotId: lot.id,
        paymentIntentId: lot.paymentIntentId,
        delta: -expired,
        reason: 'expiration',
        metadataJson: { sourceType: lot.sourceType, grantMonth: lot.grantMonth }
      })
      await adjustCachedCreditBalance({ db: tx, workspaceId, delta: -expired })
    }
  })
}

export async function consumeAiCredits({
  dbClients,
  workspaceId,
  credits,
  metadata = {}
}: {
  dbClients: DbClients
  workspaceId: string
  credits: number
  metadata?: Record<string, unknown>
}): Promise<boolean> {
  if (!Number.isInteger(credits) || credits <= 0) return true
  await ensureMonthlyAiCreditGrant({ dbClients, workspaceId })
  await expireDueAiCreditLots({ dbClients, workspaceId })

  return dbClients.adminDb.transaction(async (tx) => {
    const rows = await tx.execute<{
      id: string
      credits_remaining: number
      source_type: string
      expires_at: Date | null
    }>(sql`
      SELECT id, credits_remaining, source_type, expires_at
      FROM ai_credit_lots
      WHERE workspace_id = ${workspaceId}
        AND credits_remaining > 0
        AND (expires_at IS NULL OR expires_at > now())
      ORDER BY
        CASE WHEN source_type = 'monthly_grant' THEN 0 ELSE 1 END,
        expires_at NULLS LAST,
        created_at
      FOR UPDATE
    `)

    const available = rows.rows.reduce((sum, row) => sum + Number(row.credits_remaining), 0)
    if (available < credits) return false

    let remaining = credits
    for (const row of rows.rows) {
      if (remaining <= 0) break
      const take = Math.min(remaining, Number(row.credits_remaining))
      const nextBalance = Number(row.credits_remaining) - take
      await tx
        .update(aiCreditLots)
        .set({
          creditsRemaining: nextBalance,
          exhaustedAt: nextBalance === 0 ? new Date() : null,
          updatedAt: new Date()
        })
        .where(eq(aiCreditLots.id, row.id))
      await tx.insert(aiCreditLedger).values({
        id: generateUuidV7(),
        workspaceId,
        creditLotId: row.id,
        delta: -take,
        reason: 'usage',
        metadataJson: metadata
      })
      remaining -= take
    }

    await adjustCachedCreditBalance({ db: tx, workspaceId, delta: -credits })
    return true
  })
}

export async function applyWorkspacePlanTransition({
  dbClients,
  workspaceId,
  planTier,
  billingProvider,
  billingInterval,
  polarCustomerId,
  polarSubscriptionId,
  currentPeriodEnd,
  gracePeriodEndsAt,
  pendingPlanTier = null,
  status = 'active',
  metadata = {}
}: {
  dbClients: DbClients
  workspaceId: string
  planTier: CloudBillingPlanTier
  billingProvider: 'none' | 'polar' | 'flutterwave' | 'manual'
  billingInterval?: 'monthly' | 'annual' | null | undefined
  polarCustomerId?: string | null | undefined
  polarSubscriptionId?: string | null | undefined
  currentPeriodEnd?: Date | null | undefined
  gracePeriodEndsAt?: Date | null | undefined
  pendingPlanTier?: string | null | undefined
  status?: string
  metadata?: Record<string, unknown>
}) {
  const spec = CLOUD_PLAN_CATALOG[planTier]
  await dbClients.adminDb.transaction(async (tx) => {
    await ensureWorkspaceSubscription({ db: tx, workspaceId })
    const updateValues: Partial<typeof workspaceSubscriptions.$inferInsert> = {
      planTier,
      pendingPlanTier,
      seatLimit: spec.seatLimit,
      billingProvider,
      status,
      metadataJson: metadata,
      updatedAt: new Date()
    }
    if (billingInterval !== undefined) updateValues.billingInterval = billingInterval
    if (polarCustomerId !== undefined) updateValues.polarCustomerId = polarCustomerId
    if (polarSubscriptionId !== undefined) updateValues.polarSubscriptionId = polarSubscriptionId
    if (currentPeriodEnd !== undefined) updateValues.currentPeriodEnd = currentPeriodEnd
    if (gracePeriodEndsAt !== undefined) updateValues.gracePeriodEndsAt = gracePeriodEndsAt

    await tx
      .update(workspaceSubscriptions)
      .set(updateValues)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))

    await tx
      .update(workspaces)
      .set({ planTier, updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId))
  })
  await ensureMonthlyAiCreditGrant({ dbClients, workspaceId })
}

export async function fulfillCreditTopupIntent({
  dbClients,
  paymentIntentId
}: {
  dbClients: DbClients
  paymentIntentId: string
}): Promise<boolean> {
  return dbClients.adminDb.transaction(async (tx) => {
    const [intent] = await tx
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.id, paymentIntentId))
      .limit(1)
    if (intent?.kind !== 'ai_credit_topup' || !intent.creditPack) return false
    if (intent.status === 'succeeded') return true

    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    const lotId = await grantAiCreditLot({
      db: tx,
      workspaceId: intent.workspaceId,
      credits: intent.creditPack,
      sourceType: 'topup',
      expiresAt,
      paymentIntentId: intent.id,
      metadata: { provider: intent.provider, txRef: intent.txRef }
    })
    return Boolean(lotId)
  })
}
