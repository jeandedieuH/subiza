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
> & {
  SUBIZA_LICENSE_KEY?: string | undefined
}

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
  eeEnabled: boolean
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

function selfHostedEntitlement(eeEnabled: boolean): WorkspaceEntitlement {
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
    isPlatformAdminExempt: false,
    eeEnabled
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
  const eeEnabled = Boolean(env.SUBIZA_LICENSE_KEY)
  if (env.SUBIZA_DEPLOYMENT_MODE !== 'cloud') return selfHostedEntitlement(eeEnabled)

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
      isPlatformAdminExempt: true,
      eeEnabled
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
      isPlatformAdminExempt: false,
      eeEnabled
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
    isPlatformAdminExempt: false,
    eeEnabled
  }
}

export function entitlementHasFeature(
  entitlement: WorkspaceEntitlement,
  feature: PlanFeatureKey
): boolean {
  if (entitlement.planTier === 'oss') {
    if (feature === 'aiManaged') return false
    if (feature === 'sso' || feature === 'customRoles') return entitlement.eeEnabled
    return true
  }
  if (entitlement.isPlatformAdminExempt) return true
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
    customHelpCenterDomain: 'Custom Help Center domains',
    sso: 'SAML/OIDC single sign-on',
    customRoles: 'Custom roles'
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
  now = new Date(),
  countRejection = true
}: {
  tx: DbClient | DbTransaction
  entitlement: WorkspaceEntitlement
  workspaceId: string
  now?: Date
  countRejection?: boolean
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
    if (countRejection) {
      await tx.execute(
        sql`UPDATE workspace_usage_monthly SET over_quota_conversations = over_quota_conversations + 1, updated_at = now() WHERE workspace_id = ${workspaceId} AND month = ${month}`
      )
    }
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
      const quota = await reserveConversationQuota({
        tx,
        entitlement,
        workspaceId,
        now,
        countRejection: false
      })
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
  workspaceId,
  includePendingInvitations = false
}: {
  db: DbClient | DbTransaction
  workspaceId: string
  includePendingInvitations?: boolean
}): Promise<number> {
  const result = await db.execute<{ count: string | number }>(
    sql`SELECT count(*)::int AS count FROM workspace_members WHERE workspace_id = ${workspaceId}`
  )
  const memberCount = Number(result.rows[0]?.count ?? 0)
  if (!includePendingInvitations) return memberCount
  const pendingResult = await db.execute<{ count: string | number }>(
    sql`SELECT count(*)::int AS count FROM workspace_invitations WHERE workspace_id = ${workspaceId} AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`
  )
  return memberCount + Number(pendingResult.rows[0]?.count ?? 0)
}

export async function canAddWorkspaceMember({
  dbClients,
  tx,
  workspaceId,
  env,
  includePendingInvitations = false
}: {
  dbClients: DbClients
  tx?: DbClient | DbTransaction | undefined
  workspaceId: string
  env: WorkspaceEntitlementEnv
  includePendingInvitations?: boolean
}): Promise<{ allowed: boolean; error?: string; seatsUsed: number; seatLimit: number | null }> {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  if (entitlement.seatLimit === null) {
    return { allowed: true, seatsUsed: 0, seatLimit: null }
  }
  const db = tx ?? dbClients.adminDb
  const seatsUsed = await countWorkspaceMembers({
    db,
    workspaceId,
    includePendingInvitations
  })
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

/**
 * Checks whether a workspace member retains active access under a finite seat cap
 * (Cloud Free = 2, Starter = 5) after a downgrade. Owners are always ordered first so
 * an ownership transfer never lets an extra member slip through.
 */
export async function isUserRetainedInWorkspaceTx({
  tx,
  workspaceId,
  userId,
  planTier,
  deploymentMode,
  adminAllowlistRaw
}: {
  tx: DbClient | DbTransaction
  workspaceId: string
  userId: string
  planTier: string
  deploymentMode?: string | undefined
  adminAllowlistRaw?: string | undefined
}): Promise<boolean> {
  if (deploymentMode !== 'cloud') return true
  const resolvedTier = resolveCloudPlanTier(planTier)
  const seatLimit = CLOUD_PLAN_CATALOG[resolvedTier].seatLimit
  if (seatLimit === null) return true

  const allowlist = parsePlatformAdminAllowlist(adminAllowlistRaw)
  if (allowlist.size > 0) {
    const owners = await tx
      .select({ email: users.email, emailVerified: users.emailVerified })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')))
      .limit(20)
    if (owners.some((o) => o.emailVerified && allowlist.has(o.email.trim().toLowerCase()))) {
      return true
    }
  }

  const retained = await tx.execute<{ user_id: string }>(sql`
    SELECT user_id
    FROM workspace_members
    WHERE workspace_id = ${workspaceId}
    ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, created_at ASC
    LIMIT ${seatLimit}
  `)
  return retained.rows.some((row) => row.user_id === userId)
}

/** Retains the owner-first earliest `seatLimit` members when a Cloud workspace is capped. */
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
  if (entitlement.planTier === 'oss' || entitlement.isPlatformAdminExempt) return true
  if (entitlement.seatLimit === null) return true

  const retained = await dbClients.adminDb.execute<{ user_id: string }>(sql`
    SELECT user_id
    FROM workspace_members
    WHERE workspace_id = ${workspaceId}
    ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, created_at ASC
    LIMIT ${entitlement.seatLimit}
  `)
  return retained.rows.some((row) => row.user_id === userId)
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
