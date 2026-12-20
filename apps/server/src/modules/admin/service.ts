import { createHash, randomBytes } from 'node:crypto'
import type { KeyRingConfig } from '@subiza/auth'
import {
  adminImpersonationSessions,
  aiUsageLedger,
  and,
  applyWorkspacePlanTransition,
  asc,
  channelConnections,
  conversations,
  type DbClients,
  desc,
  ensureWorkspaceSubscription,
  eq,
  gt,
  gte,
  ilike,
  isNull,
  kbArticles,
  kbChunks,
  or,
  sessions,
  sql,
  users,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AdminUpdateUserInput,
  type AdminUpdateWorkspaceInput,
  type AdminUserSummaryDto,
  type AdminWorkspaceDetailDto,
  type AdminWorkspaceSummaryDto,
  generateUuidV7,
  hasMinimumPlatformRole,
  type ImpersonationSessionDto,
  type PlatformRole,
  toPublicId,
  workspaceAiPolicySchema
} from '@subiza/shared'
import { loadPlatformAiState, resolveRoutingProfileForWorkspace } from '../ai/managed-runtime'
import { rollupWorkspaceAnalytics } from '../analytics'
import { recordPlatformAuditLog } from './audit'

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

export async function listAdminWorkspaces({
  dbClients,
  keyConfig,
  env,
  search,
  planTier,
  status,
  limit = 100
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  search?: string | undefined
  planTier?: string | undefined
  status?: 'all' | 'active' | 'suspended' | undefined
  limit?: number | undefined
}): Promise<{ workspaces: AdminWorkspaceSummaryDto[] }> {
  const now = new Date()
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const [wsRows, memberRows, convRows, usageRows, state] = await Promise.all([
    dbClients.adminDb
      .select()
      .from(workspaces)
      .where(
        search
          ? or(ilike(workspaces.name, `%${search}%`), ilike(workspaces.slug, `%${search}%`))
          : undefined
      )
      .orderBy(desc(workspaces.createdAt))
      .limit(limit),
    dbClients.adminDb
      .select({
        workspaceId: workspaceMembers.workspaceId,
        count: sql<number>`count(*)::int`
      })
      .from(workspaceMembers)
      .groupBy(workspaceMembers.workspaceId),
    dbClients.adminDb
      .select({
        workspaceId: conversations.workspaceId,
        count: sql<number>`count(*)::int`
      })
      .from(conversations)
      .where(gte(conversations.createdAt, thirtyDaysAgo))
      .groupBy(conversations.workspaceId),
    dbClients.adminDb
      .select({
        workspaceId: aiUsageLedger.workspaceId,
        spend: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`,
        tokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens} + ${aiUsageLedger.outputTokens}), 0)::int`
      })
      .from(aiUsageLedger)
      .where(gte(aiUsageLedger.createdAt, monthStart))
      .groupBy(aiUsageLedger.workspaceId),
    loadPlatformAiState({ dbClients, keyConfig, env })
  ])

  const memberCountMap = new Map(memberRows.map((r) => [r.workspaceId, Number(r.count)]))
  const convCountMap = new Map(convRows.map((r) => [r.workspaceId, Number(r.count)]))
  const usageMap = new Map(
    usageRows.map((r) => [r.workspaceId, { spend: Number(r.spend), tokens: Number(r.tokens) }])
  )

  const filtered = wsRows.filter((row) => {
    if (planTier && planTier !== 'all' && row.planTier !== planTier) return false
    if (status && status !== 'all' && row.status !== status) return false
    return true
  })

  return {
    workspaces: filtered.map((ws) => {
      const policy = workspaceAiPolicySchema.parse(ws.aiPolicyJson ?? {})
      const profile = resolveRoutingProfileForWorkspace({
        state,
        workspaceId: ws.id,
        planTier: ws.planTier
      })
      const usage = usageMap.get(ws.id) ?? { spend: 0, tokens: 0 }
      const monthlyBudgetUsd =
        policy.monthlyBudgetUsdOverride !== undefined
          ? policy.monthlyBudgetUsdOverride
          : profile.quota.monthlyBudgetUsd
      return {
        id: toPublicId('workspace', ws.id),
        slug: ws.slug,
        name: ws.name,
        planTier: ws.planTier,
        status: (ws.status as AdminWorkspaceSummaryDto['status']) ?? 'active',
        memberCount: memberCountMap.get(ws.id) ?? 0,
        conversations30d: convCountMap.get(ws.id) ?? 0,
        mtdAiSpendUsd: usage.spend,
        mtdTokens: usage.tokens,
        monthlyBudgetUsd,
        allowByokOverride: policy.allowByokOverride ?? ws.planTier !== 'free',
        aiPaused: policy.aiPaused,
        createdAt: ws.createdAt.toISOString()
      }
    })
  }
}

export async function getAdminWorkspaceDetail({
  dbClients,
  keyConfig,
  env,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  workspaceId: string
}): Promise<
  { ok: true; workspace: AdminWorkspaceDetailDto } | { ok: false; statusCode: 404; error: string }
> {
  const [ws] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!ws) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  const now = new Date()
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  const [members, convCountRows, usageRows, channels, articlesCountRows, chunksCountRows, state] =
    await Promise.all([
      dbClients.adminDb
        .select({
          userId: users.id,
          name: users.name,
          email: users.email,
          role: workspaceMembers.role,
          presenceStatus: workspaceMembers.presenceStatus,
          createdAt: workspaceMembers.createdAt
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, workspaceId))
        .orderBy(asc(workspaceMembers.createdAt)),
      dbClients.adminDb
        .select({ count: sql<number>`count(*)::int` })
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            gte(conversations.createdAt, thirtyDaysAgo)
          )
        ),
      dbClients.adminDb
        .select({
          spend: sql<number>`COALESCE(SUM(${aiUsageLedger.estimatedCostUsd}), 0)::float8`,
          tokens: sql<number>`COALESCE(SUM(${aiUsageLedger.inputTokens} + ${aiUsageLedger.outputTokens}), 0)::int`
        })
        .from(aiUsageLedger)
        .where(
          and(eq(aiUsageLedger.workspaceId, workspaceId), gte(aiUsageLedger.createdAt, monthStart))
        ),
      dbClients.adminDb
        .select()
        .from(channelConnections)
        .where(eq(channelConnections.workspaceId, workspaceId)),
      dbClients.adminDb
        .select({ count: sql<number>`count(*)::int` })
        .from(kbArticles)
        .where(eq(kbArticles.workspaceId, workspaceId)),
      dbClients.adminDb
        .select({ count: sql<number>`count(*)::int` })
        .from(kbChunks)
        .where(eq(kbChunks.workspaceId, workspaceId)),
      loadPlatformAiState({ dbClients, keyConfig, env })
    ])

  const policy = workspaceAiPolicySchema.parse(ws.aiPolicyJson ?? {})
  const profile = resolveRoutingProfileForWorkspace({
    state,
    workspaceId: ws.id,
    planTier: ws.planTier
  })
  const monthlyBudgetUsd =
    policy.monthlyBudgetUsdOverride !== undefined
      ? policy.monthlyBudgetUsdOverride
      : profile.quota.monthlyBudgetUsd

  return {
    ok: true,
    workspace: {
      id: toPublicId('workspace', ws.id),
      slug: ws.slug,
      name: ws.name,
      planTier: ws.planTier,
      status: (ws.status as AdminWorkspaceDetailDto['status']) ?? 'active',
      memberCount: members.length,
      conversations30d: Number(convCountRows[0]?.count ?? 0),
      mtdAiSpendUsd: Number(usageRows[0]?.spend ?? 0),
      mtdTokens: Number(usageRows[0]?.tokens ?? 0),
      monthlyBudgetUsd,
      allowByokOverride: policy.allowByokOverride ?? ws.planTier !== 'free',
      aiPaused: policy.aiPaused,
      createdAt: ws.createdAt.toISOString(),
      customDomain: ws.customDomain ?? null,
      retentionDays: ws.retentionDays,
      suspendedAt: ws.suspendedAt ? ws.suspendedAt.toISOString() : null,
      suspendedReason: ws.suspendedReason ?? null,
      aiPolicy: policy,
      effectiveModels: {
        router: policy.routerModelOverride ?? profile.slots.router.primaryModelRef,
        supportAgent: policy.agentModelOverride ?? profile.slots.support_agent.primaryModelRef,
        copilot: policy.copilotModelOverride ?? profile.slots.copilot.primaryModelRef,
        embedding: policy.embeddingModelOverride ?? profile.slots.embedding.primaryModelRef
      },
      channels: channels.map((ch) => ({
        id: toPublicId('channelConnection', ch.id),
        provider: ch.provider,
        name: ch.name,
        status: ch.status,
        lastError: ch.metadataJson.lastError ?? null
      })),
      kbStats: {
        articlesCount: Number(articlesCountRows[0]?.count ?? 0),
        chunksCount: Number(chunksCountRows[0]?.count ?? 0)
      },
      members: members.map((m) => ({
        userId: toPublicId('user', m.userId),
        name: m.name,
        email: m.email,
        role: m.role,
        presenceStatus: m.presenceStatus,
        createdAt: m.createdAt.toISOString()
      }))
    }
  }
}

export async function updateAdminWorkspace({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  input,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: Pick<AppEnv, 'AI_GATEWAY_API_KEY'>
  workspaceId: string
  input: AdminUpdateWorkspaceInput
  actorUserId: string
  ipAddress: string | null
}): Promise<
  { ok: true; workspace: AdminWorkspaceDetailDto } | { ok: false; statusCode: 404; error: string }
> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!existing) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  const existingPolicy = workspaceAiPolicySchema.parse(existing.aiPolicyJson ?? {})
  const nextPolicy = input.aiPolicy
    ? workspaceAiPolicySchema.parse({ ...existingPolicy, ...input.aiPolicy })
    : existingPolicy

  const nextStatus = input.status ?? existing.status
  const suspendedAt = nextStatus === 'suspended' ? (existing.suspendedAt ?? new Date()) : null
  const suspendedReason =
    nextStatus === 'suspended'
      ? input.suspendedReason !== undefined
        ? input.suspendedReason
        : existing.suspendedReason
      : null

  await dbClients.adminDb
    .update(workspaces)
    .set({
      ...(input.planTier !== undefined ? { planTier: input.planTier } : {}),
      ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
      status: nextStatus,
      suspendedAt,
      suspendedReason,
      aiPolicyJson: nextPolicy,
      updatedAt: new Date()
    })
    .where(eq(workspaces.id, workspaceId))

  // Entitlements resolve plan tiers from workspace_subscriptions while admin views read
  // workspaces.plan_tier, so a manual plan change must update both through the same
  // transition path as billing before the new tier actually takes effect.
  if (
    input.planTier !== undefined &&
    input.planTier !== existing.planTier &&
    input.planTier !== 'oss'
  ) {
    const subscription = await ensureWorkspaceSubscription({
      db: dbClients.adminDb,
      workspaceId
    })
    await applyWorkspacePlanTransition({
      dbClients,
      workspaceId,
      planTier: input.planTier,
      billingProvider: subscription.billingProvider as 'none' | 'polar' | 'flutterwave' | 'manual',
      billingInterval: subscription.billingInterval as 'monthly' | 'annual' | null,
      polarCustomerId: subscription.polarCustomerId,
      polarSubscriptionId: subscription.polarSubscriptionId,
      currentPeriodEnd: subscription.currentPeriodEnd,
      gracePeriodEndsAt: subscription.gracePeriodEndsAt,
      status: subscription.status,
      metadata: subscription.metadataJson
    })
  }

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.workspace.updated',
    targetType: 'workspace',
    targetId: toPublicId('workspace', workspaceId),
    reason: input.reason ?? null,
    before: {
      planTier: existing.planTier,
      status: existing.status,
      retentionDays: existing.retentionDays,
      aiPolicy: existingPolicy
    },
    after: {
      planTier: input.planTier ?? existing.planTier,
      status: nextStatus,
      retentionDays: input.retentionDays ?? existing.retentionDays,
      aiPolicy: nextPolicy
    },
    ipAddress
  })

  return getAdminWorkspaceDetail({ dbClients, keyConfig, env, workspaceId })
}

export async function triggerAdminWorkspaceRollup({
  dbClients,
  workspaceId,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  workspaceId: string
  actorUserId: string
  ipAddress: string | null
}): Promise<{ ok: boolean }> {
  await rollupWorkspaceAnalytics({ dbClients, workspaceId })
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.workspace.rollup_triggered',
    targetType: 'workspace',
    targetId: toPublicId('workspace', workspaceId),
    ipAddress
  })
  return { ok: true }
}

export async function createAdminImpersonationSession({
  dbClients,
  env,
  workspaceId,
  adminUserId,
  reason,
  readOnly,
  ipAddress
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'PLATFORM_URL'>
  workspaceId: string
  adminUserId: string
  reason: string
  readOnly: boolean
  ipAddress: string | null
}): Promise<
  { ok: true; session: ImpersonationSessionDto } | { ok: false; statusCode: 404; error: string }
> {
  const [ws] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!ws) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  const rawToken = randomBytes(24).toString('hex')
  const id = generateUuidV7()
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000)

  await dbClients.adminDb.insert(adminImpersonationSessions).values({
    id,
    adminUserId,
    workspaceId,
    tokenHash: hashToken(rawToken),
    reason,
    readOnly,
    expiresAt
  })

  await recordPlatformAuditLog({
    dbClients,
    actorUserId: adminUserId,
    action: 'platform.workspace.impersonation_started',
    targetType: 'workspace',
    targetId: toPublicId('workspace', workspaceId),
    reason,
    after: { readOnly, expiresAt: expiresAt.toISOString() },
    ipAddress
  })

  const platformBase = env.PLATFORM_URL.replace(/\/+$/, '')
  return {
    ok: true,
    session: {
      id: toPublicId('impersonationSession', id),
      workspaceId: toPublicId('workspace', ws.id),
      workspaceSlug: ws.slug,
      workspaceName: ws.name,
      readOnly,
      reason,
      expiresAt: expiresAt.toISOString(),
      launchUrl: `${platformBase}/#impersonate=${encodeURIComponent(rawToken)}`
    }
  }
}

export async function exchangeAdminImpersonationToken({
  dbClients,
  token,
  actorUserId
}: {
  dbClients: DbClients
  token: string
  actorUserId: string
}): Promise<
  | { ok: true; workspaceId: string; readOnly: boolean; maxAgeSeconds: number }
  | { ok: false; statusCode: 403 | 404; error: string }
> {
  const tokenHash = hashToken(token)
  const [session] = await dbClients.adminDb
    .select()
    .from(adminImpersonationSessions)
    .where(
      and(
        eq(adminImpersonationSessions.tokenHash, tokenHash),
        isNull(adminImpersonationSessions.revokedAt),
        gt(adminImpersonationSessions.expiresAt, new Date())
      )
    )
    .limit(1)
  if (!session) {
    return { ok: false, statusCode: 404, error: 'Invalid or expired impersonation token' }
  }
  if (session.adminUserId !== actorUserId) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Impersonation token belongs to another administrator'
    }
  }
  const maxAgeSeconds = Math.max(60, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000))
  return {
    ok: true,
    workspaceId: toPublicId('workspace', session.workspaceId),
    readOnly: session.readOnly,
    maxAgeSeconds
  }
}

export async function revokeAdminImpersonationSession({
  dbClients,
  sessionId,
  actorUserId,
  actorPlatformRole = 'platform_admin',
  ipAddress
}: {
  dbClients: DbClients
  sessionId: string
  actorUserId: string
  actorPlatformRole?: PlatformRole | undefined
  ipAddress: string | null
}): Promise<{ ok: true } | { ok: false; statusCode: 403 | 404; error: string }> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(adminImpersonationSessions)
    .where(eq(adminImpersonationSessions.id, sessionId))
    .limit(1)
  if (!existing) return { ok: false, statusCode: 404, error: 'Impersonation session not found' }

  if (
    existing.adminUserId !== actorUserId &&
    !hasMinimumPlatformRole({ role: actorPlatformRole, required: 'platform_admin' })
  ) {
    return { ok: false, statusCode: 403, error: 'Forbidden' }
  }

  await dbClients.adminDb
    .update(adminImpersonationSessions)
    .set({ revokedAt: new Date() })
    .where(eq(adminImpersonationSessions.id, sessionId))

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.workspace.impersonation_revoked',
    targetType: 'impersonation_session',
    targetId: toPublicId('impersonationSession', sessionId),
    ipAddress
  })
  return { ok: true }
}

export async function listAdminUsers({
  dbClients,
  search,
  platformRole,
  limit = 100
}: {
  dbClients: DbClients
  search?: string | undefined
  platformRole?: string | undefined
  limit?: number | undefined
}): Promise<{ users: AdminUserSummaryDto[] }> {
  const now = new Date()
  const [userRows, membershipRows, sessionRows] = await Promise.all([
    dbClients.adminDb
      .select()
      .from(users)
      .where(
        search ? or(ilike(users.name, `%${search}%`), ilike(users.email, `%${search}%`)) : undefined
      )
      .orderBy(desc(users.createdAt))
      .limit(limit),
    dbClients.adminDb
      .select({
        userId: workspaceMembers.userId,
        count: sql<number>`count(*)::int`
      })
      .from(workspaceMembers)
      .groupBy(workspaceMembers.userId),
    dbClients.adminDb
      .select({
        userId: sessions.userId,
        count: sql<number>`count(*)::int`
      })
      .from(sessions)
      .where(gte(sessions.expiresAt, now))
      .groupBy(sessions.userId)
  ])

  const wsCountMap = new Map(membershipRows.map((r) => [r.userId, Number(r.count)]))
  const sessionCountMap = new Map(sessionRows.map((r) => [r.userId, Number(r.count)]))

  const filtered = userRows.filter((row) => {
    if (platformRole && platformRole !== 'all' && row.platformRole !== platformRole) return false
    return true
  })

  return {
    users: filtered.map((u) => ({
      id: toPublicId('user', u.id),
      name: u.name,
      email: u.email,
      emailVerified: u.emailVerified,
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
      platformRole: (u.platformRole as PlatformRole) ?? 'user',
      workspaceCount: wsCountMap.get(u.id) ?? 0,
      activeSessionCount: sessionCountMap.get(u.id) ?? 0,
      createdAt: u.createdAt.toISOString()
    }))
  }
}

export async function updateAdminUser({
  dbClients,
  userId,
  input,
  actorUserId,
  actorPlatformRole,
  ipAddress
}: {
  dbClients: DbClients
  userId: string
  input: AdminUpdateUserInput
  actorUserId: string
  actorPlatformRole: PlatformRole
  ipAddress: string | null
}): Promise<
  | { ok: true; user: AdminUserSummaryDto }
  | { ok: false; statusCode: 403 | 404 | 409; error: string }
> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!existing) return { ok: false, statusCode: 404, error: 'User not found' }

  if (existing.platformRole === 'super_admin' && actorPlatformRole !== 'super_admin') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Only super_admin can modify a super_admin account'
    }
  }

  if (input.platformRole !== undefined) {
    if (actorPlatformRole !== 'super_admin') {
      return { ok: false, statusCode: 403, error: 'Only super_admin can change platform roles' }
    }
    if (userId === actorUserId && input.platformRole !== 'super_admin') {
      return { ok: false, statusCode: 409, error: 'Cannot demote your own super_admin role' }
    }
  }

  const [updated] = await dbClients.adminDb
    .update(users)
    .set({
      ...(input.platformRole !== undefined ? { platformRole: input.platformRole } : {}),
      ...(input.emailVerified !== undefined ? { emailVerified: input.emailVerified } : {}),
      updatedAt: new Date()
    })
    .where(eq(users.id, userId))
    .returning()

  if (!updated) return { ok: false, statusCode: 404, error: 'User not found' }

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.user.updated',
    targetType: 'user',
    targetId: toPublicId('user', userId),
    reason: input.reason ?? null,
    before: { platformRole: existing.platformRole, emailVerified: existing.emailVerified },
    after: { platformRole: updated.platformRole, emailVerified: updated.emailVerified },
    ipAddress
  })

  return {
    ok: true,
    user: {
      id: toPublicId('user', updated.id),
      name: updated.name,
      email: updated.email,
      emailVerified: updated.emailVerified,
      twoFactorEnabled: Boolean(updated.twoFactorEnabled),
      platformRole: (updated.platformRole as PlatformRole) ?? 'user',
      workspaceCount: 0,
      activeSessionCount: 0,
      createdAt: updated.createdAt.toISOString()
    }
  }
}

export async function revokeAdminUserSessions({
  dbClients,
  userId,
  actorUserId,
  actorPlatformRole = 'platform_admin',
  ipAddress
}: {
  dbClients: DbClients
  userId: string
  actorUserId: string
  actorPlatformRole?: PlatformRole | undefined
  ipAddress: string | null
}): Promise<{ ok: true } | { ok: false; statusCode: 403 | 404; error: string }> {
  const [target] = await dbClients.adminDb
    .select({ platformRole: users.platformRole })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!target) return { ok: false, statusCode: 404, error: 'User not found' }
  if (target.platformRole === 'super_admin' && actorPlatformRole !== 'super_admin') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Only super_admin can revoke sessions for a super_admin account'
    }
  }

  await dbClients.adminDb.delete(sessions).where(eq(sessions.userId, userId))
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.user.sessions_revoked',
    targetType: 'user',
    targetId: toPublicId('user', userId),
    ipAddress
  })
  return { ok: true }
}
