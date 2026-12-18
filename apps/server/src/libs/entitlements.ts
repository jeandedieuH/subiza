import {
  and,
  conversations,
  type DbClient,
  type DbClients,
  type DbTransaction,
  eq,
  sql,
  users,
  workspaceMembers,
  workspaceSubscriptions,
  workspaces,
  workspaceUsageMonthly
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  CLOUD_PLAN_CATALOG,
  type CloudBillingPlanTier,
  type PlanFeatureKey,
  planHasFeature,
  resolveCloudPlanTier
} from '@subiza/shared'

export type WorkspaceEntitlementEnv = Pick<
  AppEnv,
  'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'
>

export interface WorkspaceEntitlement {
  deploymentMode: 'cloud' | 'self-hosted'
  planTier: CloudBillingPlanTier | 'oss'
  seatLimit: number | null
  monthlyConversationLimit: number | null
  monthlyAiCredits: number
  status: string
  billingProvider: string
  billingInterval: string | null
  currentPeriodEnd: Date | null
  gracePeriodEndsAt: Date | null
  isPlatformAdminExempt: boolean
}

export function parsePlatformAdminAllowlist(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  )
}

/**
 * Owner-only is deliberate: platform admins may join customer workspaces for support,
 * and membership alone must not turn that customer's workspace into a complimentary one.
 */
export async function isWorkspaceOwnedByPlatformAdmin({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: Pick<AppEnv, 'ADMIN_ALLOWLIST_EMAILS'>
}): Promise<boolean> {
  const allowlist = parsePlatformAdminAllowlist(env.ADMIN_ALLOWLIST_EMAILS)
  if (allowlist.size === 0) return false

  const ownerRows = await dbClients.adminDb
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')))

  return ownerRows.some((row) => row.emailVerified && allowlist.has(row.email.trim().toLowerCase()))
}

export function currentUtcMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7)
}

function selfHostedEntitlement(): WorkspaceEntitlement {
  return {
    deploymentMode: 'self-hosted',
    planTier: 'oss',
    seatLimit: null,
    monthlyConversationLimit: null,
    monthlyAiCredits: 0,
    status: 'active',
    billingProvider: 'none',
    billingInterval: null,
    currentPeriodEnd: null,
    gracePeriodEndsAt: null,
    isPlatformAdminExempt: false
  }
}

export async function resolveWorkspaceEntitlement({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: WorkspaceEntitlementEnv
}): Promise<WorkspaceEntitlement> {
  if (env.SUBIZA_DEPLOYMENT_MODE !== 'cloud') return selfHostedEntitlement()

  const [subscriptionRow, isPlatformAdminExempt] = await Promise.all([
    dbClients.adminDb
      .select()
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
      .limit(1),
    isWorkspaceOwnedByPlatformAdmin({ dbClients, workspaceId, env })
  ])
  const row = subscriptionRow[0]

  if (isPlatformAdminExempt) {
    const enterprise = CLOUD_PLAN_CATALOG.enterprise
    return {
      deploymentMode: 'cloud',
      planTier: 'enterprise',
      seatLimit: enterprise.seatLimit,
      monthlyConversationLimit: enterprise.monthlyConversationLimit,
      monthlyAiCredits: enterprise.monthlyAiCredits,
      status: 'active',
      billingProvider: 'none',
      billingInterval: null,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      isPlatformAdminExempt: true
    }
  }

  if (!row) {
    const free = CLOUD_PLAN_CATALOG.free
    return {
      deploymentMode: 'cloud',
      planTier: 'free',
      seatLimit: free.seatLimit,
      monthlyConversationLimit: free.monthlyConversationLimit,
      monthlyAiCredits: free.monthlyAiCredits,
      status: 'active',
      billingProvider: 'none',
      billingInterval: null,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      isPlatformAdminExempt: false
    }
  }

  const tier = resolveCloudPlanTier(row.planTier)
  const spec = CLOUD_PLAN_CATALOG[tier]
  return {
    deploymentMode: 'cloud',
    planTier: tier,
    seatLimit: row.seatLimit ?? spec.seatLimit,
    monthlyConversationLimit: spec.monthlyConversationLimit,
    monthlyAiCredits: spec.monthlyAiCredits,
    status: row.status,
    billingProvider: row.billingProvider,
    billingInterval: row.billingInterval,
    currentPeriodEnd: row.currentPeriodEnd,
    gracePeriodEndsAt: row.gracePeriodEndsAt,
    isPlatformAdminExempt: false
  }
}

export function entitlementHasFeature(
  entitlement: WorkspaceEntitlement,
  feature: PlanFeatureKey
): boolean {
  if (entitlement.planTier === 'oss') return true
  return planHasFeature(entitlement.planTier, feature)
}

export async function workspaceHasFeature({
  dbClients,
  workspaceId,
  env,
  feature
}: {
  dbClients: DbClients
  workspaceId: string
  env: WorkspaceEntitlementEnv
  feature: PlanFeatureKey
}): Promise<boolean> {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  return entitlementHasFeature(entitlement, feature)
}

export function featureError(feature: PlanFeatureKey): string {
  const labels: Record<PlanFeatureKey, string> = {
    liveChat: 'Live chat',
    emailChannel: 'Email channels',
    helpCenter: 'Help Center',
    workflows: 'Workflows and automation',
    teamRouting: 'Team routing',
    integrations: 'Integrations',
    aiByok: 'Bring-your-own-key AI',
    aiManaged: 'Managed AI',
    whatsapp: 'WhatsApp',
    whiteLabel: 'White-labeling',
    privatePortals: 'Private portals',
    customHelpCenterDomain: 'Custom Help Center domains'
  }
  return `${labels[feature]} is not included in this workspace plan`
}

/**
 * Reserves a conversation slot inside the caller's transaction. The row is locked before
 * incrementing so concurrent inbound webhooks cannot oversell a finite monthly quota.
 */
export async function reserveConversationQuota({
  tx,
  entitlement,
  workspaceId,
  now = new Date()
}: {
  tx: DbClient | DbTransaction
  entitlement: WorkspaceEntitlement
  workspaceId: string
  now?: Date
}): Promise<{
  allowed: boolean
  overQuota: boolean
  month: string
  used: number
  limit: number | null
}> {
  const limit = entitlement.monthlyConversationLimit
  const month = currentUtcMonth(now)
  if (entitlement.planTier === 'oss' || limit === null) {
    return { allowed: true, overQuota: false, month, used: 0, limit: null }
  }

  await tx
    .insert(workspaceUsageMonthly)
    .values({ workspaceId, month, conversationsStarted: 0, overQuotaConversations: 0 })
    .onConflictDoNothing({
      target: [workspaceUsageMonthly.workspaceId, workspaceUsageMonthly.month]
    })

  const locked = await tx.execute<{ conversations_started: number }>(
    sql`SELECT conversations_started FROM workspace_usage_monthly WHERE workspace_id = ${workspaceId} AND month = ${month} FOR UPDATE`
  )
  const used = Number(locked.rows[0]?.conversations_started ?? 0)
  if (used >= limit) {
    await tx.execute(
      sql`UPDATE workspace_usage_monthly SET over_quota_conversations = over_quota_conversations + 1, updated_at = now() WHERE workspace_id = ${workspaceId} AND month = ${month}`
    )
    return { allowed: false, overQuota: true, month, used, limit }
  }

  await tx.execute(
    sql`UPDATE workspace_usage_monthly SET conversations_started = conversations_started + 1, updated_at = now() WHERE workspace_id = ${workspaceId} AND month = ${month}`
  )
  return { allowed: true, overQuota: false, month, used: used + 1, limit }
}

export const entitlementJobNames = {
  releaseOverQuota: 'entitlements.release-over-quota'
} as const

/**
 * Releases quarantined conversations in arrival order when a new month starts or an upgrade
 * raises the workspace cap. The conversation row is locked before reserving quota so parallel
 * sweep replicas cannot both spend one slot for the same thread.
 */
export async function releaseOverQuotaConversations({
  dbClients,
  workspaceId,
  env,
  now = new Date(),
  limit = 100
}: {
  dbClients: DbClients
  workspaceId: string
  env: WorkspaceEntitlementEnv
  now?: Date
  limit?: number
}): Promise<number> {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  const candidates = await dbClients.adminDb
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, 'over_quota')))
    .orderBy(conversations.createdAt)
    .limit(limit)

  let released = 0
  for (const candidate of candidates) {
    const didRelease = await dbClients.adminDb.transaction(async (tx) => {
      const locked = await tx.execute<{ status: string }>(
        sql`SELECT status FROM conversations WHERE workspace_id = ${workspaceId} AND id = ${candidate.id} FOR UPDATE`
      )
      if (locked.rows[0]?.status !== 'over_quota') return false
      const quota = await reserveConversationQuota({ tx, entitlement, workspaceId, now })
      if (!quota.allowed) return false
      await tx
        .update(conversations)
        .set({ status: 'open', updatedAt: now })
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, candidate.id)))
      return true
    })
    if (!didRelease) break
    released += 1
  }
  return released
}

export async function countWorkspaceMembers({
  db,
  workspaceId
}: {
  db: DbClient | DbTransaction
  workspaceId: string
}): Promise<number> {
  const result = await db.execute<{ count: string | number }>(
    sql`SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id = ${workspaceId}`
  )
  return Number(result.rows[0]?.count ?? 0)
}

export async function canAddWorkspaceMember({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: WorkspaceEntitlementEnv
}): Promise<{ allowed: boolean; error?: string; seatsUsed: number; seatLimit: number | null }> {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  if (entitlement.seatLimit === null) {
    return { allowed: true, seatsUsed: 0, seatLimit: null }
  }
  const seatsUsed = await countWorkspaceMembers({ db: dbClients.adminDb, workspaceId })
  if (seatsUsed >= entitlement.seatLimit) {
    return {
      allowed: false,
      seatsUsed,
      seatLimit: entitlement.seatLimit,
      error: `Your plan allows ${entitlement.seatLimit} workspace members. Upgrade to add more teammates.`
    }
  }
  return { allowed: true, seatsUsed, seatLimit: entitlement.seatLimit }
}

/** Owner plus the earliest two members retain access when a workspace is on Free. */
export async function userCanAccessWorkspaceOnCurrentPlan({
  dbClients,
  workspaceId,
  userId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  env: WorkspaceEntitlementEnv
}): Promise<boolean> {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  if (entitlement.planTier !== 'free') return true
  const rows = await dbClients.adminDb
    .select({ userId: workspaceMembers.userId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(workspaceMembers.createdAt)
    .limit(2)
  if (rows.some((row) => row.userId === userId)) return true
  const [membership] = await dbClients.adminDb
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
    .limit(1)
  return membership?.role === 'owner'
}

export async function workspaceSlugForId({
  db,
  workspaceId
}: {
  db: DbClient | DbTransaction
  workspaceId: string
}): Promise<string | null> {
  const [workspace] = await db
    .select({ slug: workspaces.slug })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  return workspace?.slug ?? null
}

export function isResolvedConversationStatus(status: string): boolean {
  return status === 'resolved' || status === 'over_quota'
}
