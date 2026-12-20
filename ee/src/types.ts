import type { KeyRingConfig, SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import type { PlanFeatureKey, WorkspaceRole } from '@subiza/shared'
import type { AnyElysia } from 'elysia'
import type { EnterpriseDeps } from '../../apps/server/src/libs/ee-loader'
import type { JobQueue } from '../../apps/server/src/libs/job-queue'
import type { AppLogger } from '../../apps/server/src/libs/logger'

export interface EnterpriseLogger {
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
  debug: (obj: unknown, msg?: string) => void
}

export interface EnterprisePluginContext {
  app: AnyElysia
  dbClients: DbClients
  auth: SubizaAuth
  authPlugin: AnyElysia
  keyConfig: KeyRingConfig
  env: AppEnv
  jobQueue?: JobQueue
  registerWorkers?: boolean
  logger: AppLogger
  deps: EnterpriseDeps
}

/**
 * Verifies workspace membership, minimum role, and Cloud finite-seat retention.
 */
export async function requireEnterpriseWorkspaceRole({
  ctx,
  workspaceId,
  userId,
  requiredRole
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  userId: string
  requiredRole: WorkspaceRole
}): Promise<{ role: WorkspaceRole } | null> {
  const { withWorkspace, workspaceMembers, workspaces, eq, and } = ctx.deps.db
  const { hasMinimumRole } = ctx.deps.shared

  const access = await withWorkspace({ db: ctx.dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ role: workspaceMembers.role, status: workspaces.status })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId))
      )
      .limit(1)

    if (row?.status !== 'active') return null
    const role = row.role as WorkspaceRole
    if (!hasMinimumRole({ role, required: requiredRole })) return null
    return { role }
  })
  if (!access) return null

  const retained = await ctx.deps.userCanAccessWorkspaceOnCurrentPlan({
    dbClients: ctx.dbClients,
    workspaceId,
    userId,
    env: ctx.env
  })
  return retained ? access : null
}

/**
 * On Cloud mode, SSO and Custom Roles are restricted to Enterprise workspaces (or
 * platform-admin exempt workspaces). On self-hosted mode, loading /ee via license key unlocks them.
 */
export async function requireEnterprisePlan({
  ctx,
  workspaceId,
  feature
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  feature: Extract<PlanFeatureKey, 'sso' | 'customRoles'>
}): Promise<boolean> {
  if (ctx.env.SUBIZA_DEPLOYMENT_MODE !== 'cloud') return true
  const entitlement = await ctx.deps.resolveWorkspaceEntitlement({
    dbClients: ctx.dbClients,
    workspaceId,
    env: ctx.env
  })
  if (entitlement.isPlatformAdminExempt) return true
  return ctx.deps.shared.planHasFeature(
    entitlement.planTier === 'oss' ? 'enterprise' : entitlement.planTier,
    feature
  )
}
