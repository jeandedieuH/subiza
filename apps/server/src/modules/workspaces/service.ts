import { randomBytes } from 'node:crypto'
import { resolveCname, resolveTxt } from 'node:dns/promises'
import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  and,
  asc,
  attachments,
  auditLogs,
  type DbClient,
  type DbClients,
  type DbTransaction,
  desc,
  eq,
  sql,
  teamMembers,
  teams,
  users,
  withUser,
  withWorkspace,
  workspaceMembers,
  workspaceSubscriptions,
  workspaces,
  workspaceUsageMonthly
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  DEFAULT_BRAND_COLOR,
  generateUuidV7,
  hasMinimumRole,
  normalizeWidgetVisibility,
  PLAN_FEATURE_KEYS,
  type PlanFeatureKey,
  type PresenceStatus,
  type SlugAvailabilityResponse,
  type TeamRoutingMode,
  type TeamSummary,
  toPublicId,
  type UpdateWorkspaceInput,
  type WorkspaceCreationEligibility,
  type WorkspaceMemberSummaryDto,
  type WorkspaceRole,
  workspaceSlugSchema
} from '@subiza/shared'
import {
  countWorkspaceMembers,
  currentUtcMonth,
  entitlementHasFeature,
  featureError,
  isUserRetainedInWorkspaceTx,
  resolveWorkspaceEntitlement,
  workspaceHasFeature
} from '../../libs/entitlements'
import type { StorageDriver } from '../../libs/storage'
import {
  buildWorkspaceLogoPublicUrl,
  extractManagedWorkspaceLogoKey,
  storeWorkspaceLogoFile
} from './logo'
import type {
  AuditLogsDto,
  CreateTeamBody,
  CreateTeamDto,
  CreateWorkspaceBody,
  CreateWorkspaceDto,
  HmacSecretDto,
  MemberDto,
  TeamDto,
  UpdateMemberBody,
  UpdateTeamBody,
  WorkspaceDetailDto,
  WorkspaceListDto,
  WorkspaceMembersDto,
  WorkspaceTeamsDto
} from './model'
import {
  hasChannelsAccess,
  hasContactsAccess,
  hasKbAccess,
  hasSettingsAccess,
  hasWorkflowsAccess,
  resolveMemberPermissionsInTx
} from './permissions'
import {
  isPgUniqueViolation,
  isWorkspaceSlugAvailable,
  provisionWorkspace,
  resolveWorkspaceCreationEligibility
} from './provisioning'

type TeamEntitlementEnv = Partial<Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>>

async function teamRoutingDenied({
  dbClients,
  workspaceId,
  env
}: {
  dbClients: DbClients
  workspaceId: string
  env: TeamEntitlementEnv | undefined
}) {
  if (!env?.SUBIZA_DEPLOYMENT_MODE) return null
  const allowed = await workspaceHasFeature({
    dbClients,
    workspaceId,
    env: {
      SUBIZA_DEPLOYMENT_MODE: env.SUBIZA_DEPLOYMENT_MODE,
      ADMIN_ALLOWLIST_EMAILS: env.ADMIN_ALLOWLIST_EMAILS ?? ''
    },
    feature: 'teamRouting'
  })
  return allowed
    ? null
    : { ok: false as const, statusCode: 403 as const, error: featureError('teamRouting') }
}

function toSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

export type WorkspacePermissionResource = 'contacts' | 'kb' | 'workflows' | 'channels' | 'settings'

export async function requireWorkspaceAccess({
  db,
  workspaceId,
  userId,
  requiredRole,
  env,
  resource,
  accessLevel = 'write'
}: {
  db: DbClient
  workspaceId: string
  userId: string
  requiredRole: WorkspaceRole
  env?:
    | Partial<
        Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS' | 'SUBIZA_LICENSE_KEY'>
      >
    | undefined
  resource?: WorkspacePermissionResource | undefined
  accessLevel?: 'read' | 'write' | undefined
}): Promise<{ role: WorkspaceRole } | null> {
  const deploymentMode = env?.SUBIZA_DEPLOYMENT_MODE ?? process.env.SUBIZA_DEPLOYMENT_MODE
  const adminAllowlist = env?.ADMIN_ALLOWLIST_EMAILS ?? process.env.ADMIN_ALLOWLIST_EMAILS
  return withWorkspace({ db, workspaceId }, async (tx) => {
    if (resource) {
      const perms = await resolveMemberPermissionsInTx({
        tx,
        workspaceId,
        userId,
        requiredRole,
        ...(env ? { env } : {})
      })
      if (!perms) return null
      const allowed =
        resource === 'contacts'
          ? hasContactsAccess(perms, accessLevel)
          : resource === 'kb'
            ? hasKbAccess(perms, accessLevel)
            : resource === 'workflows'
              ? hasWorkflowsAccess(perms)
              : resource === 'channels'
                ? hasChannelsAccess(perms)
                : hasSettingsAccess(perms)
      if (!allowed) return null
      // When no custom role is attached, preserve the minimum built-in role requirement.
      if (!perms.customRoleId && !hasMinimumRole({ role: perms.role, required: requiredRole })) {
        return null
      }
      return { role: perms.role }
    }

    const [membership] = await tx
      .select({
        role: workspaceMembers.role,
        status: workspaces.status,
        planTier: workspaces.planTier
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId))
      )
      .limit(1)

    if (membership?.status !== 'active') return null

    // Cloud plans with finite seat limits (Free = 2, Starter = 5) retain owner-first
    // earliest members active after a downgrade. Everyone else remains in workspace_members
    // (no data loss) but cannot use the workspace until upgraded again.
    const retained = await isUserRetainedInWorkspaceTx({
      tx,
      workspaceId,
      userId,
      planTier: membership.planTier,
      deploymentMode,
      adminAllowlistRaw: adminAllowlist
    })
    if (!retained) return null

    const role = membership.role as WorkspaceRole
    if (!hasMinimumRole({ role, required: requiredRole })) return null

    return { role }
  })
}

export async function listUserWorkspaces({
  dbClients,
  userId
}: {
  dbClients: DbClients
  userId: string
}): Promise<WorkspaceListDto> {
  const rows = await withUser({ db: dbClients.appDb, userId }, async (tx) => {
    return tx
      .select({
        id: workspaces.id,
        slug: workspaces.slug,
        name: workspaces.name,
        role: workspaceMembers.role,
        planTier: workspaces.planTier,
        createdAt: workspaces.createdAt
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId))
      .orderBy(asc(workspaces.createdAt))
  })

  return {
    workspaces: rows.map((row) => ({
      id: toPublicId('workspace', row.id),
      slug: row.slug,
      name: row.name,
      role: row.role as WorkspaceRole,
      planTier: row.planTier,
      createdAt: row.createdAt.toISOString()
    }))
  }
}

export async function getWorkspaceCreationEligibility({
  dbClients,
  env,
  userId,
  emailVerified
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'MAX_OWNED_WORKSPACES'>
  userId: string
  emailVerified: boolean
}): Promise<WorkspaceCreationEligibility> {
  const ownedRows = await withUser({ db: dbClients.appDb, userId }, async (tx) => {
    return tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, 'owner')))
  })

  return resolveWorkspaceCreationEligibility({
    env,
    ownedCount: ownedRows.length,
    emailVerified
  })
}

export async function checkWorkspaceSlugAvailability({
  dbClients,
  slug
}: {
  dbClients: DbClients
  slug: string
}): Promise<SlugAvailabilityResponse> {
  const parsed = workspaceSlugSchema.safeParse(slug)
  if (!parsed.success) {
    return {
      slug: slug.trim().toLowerCase(),
      available: false,
      reason: parsed.error.issues[0]?.message ?? 'Invalid workspace slug'
    }
  }

  const available = await isWorkspaceSlugAvailable({ dbClients, slug: parsed.data })
  return {
    slug: parsed.data,
    available,
    reason: available ? null : 'This workspace slug is already taken'
  }
}

export type CreateWorkspaceResult =
  { ok: true; data: CreateWorkspaceDto } | { ok: false; statusCode: 403 | 409; error: string }

export async function createUserWorkspace({
  dbClients,
  env,
  keyConfig,
  userId,
  emailVerified,
  input
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'MAX_OWNED_WORKSPACES'>
  keyConfig: KeyRingConfig
  userId: string
  emailVerified: boolean
  input: CreateWorkspaceBody
}): Promise<CreateWorkspaceResult> {
  const available = await isWorkspaceSlugAvailable({ dbClients, slug: input.slug })
  if (!available) {
    return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
  }

  try {
    return await withUser({ db: dbClients.appDb, userId }, async (tx) => {
      // Serialize concurrent workspace creation per user so MAX_OWNED_WORKSPACES cannot be raced.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ws_create:' || ${userId}))`)
      const ownedRows = await tx
        .select({ id: workspaceMembers.id })
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.role, 'owner')))

      const eligibility = resolveWorkspaceCreationEligibility({
        env,
        ownedCount: ownedRows.length,
        emailVerified
      })
      if (!eligibility.canCreate) {
        return {
          ok: false as const,
          statusCode: 403 as const,
          error: eligibility.reason ?? 'Forbidden'
        }
      }

      const workspace = await provisionWorkspace({
        dbClients,
        db: tx,
        keyConfig,
        ownerUserId: userId,
        name: input.name,
        slug: input.slug,
        auditAction: 'workspace.created',
        initialPlanTier: env.SUBIZA_DEPLOYMENT_MODE === 'cloud' ? 'free' : 'oss'
      })
      return { ok: true as const, data: { workspace } }
    })
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
    }
    throw error
  }
}

export interface MemberRoleChangeCheckInput {
  actorRole: WorkspaceRole
  actorUserId: string
  targetRole: WorkspaceRole
  targetUserId: string
  nextRole: WorkspaceRole | undefined
  ownerCount: number
}

export type MemberGuardResult = { ok: true } | { ok: false; statusCode: 403 | 409; error: string }

/**
 * Pure role-hierarchy & last-owner guard for workspace member role updates.
 */
export function validateMemberRoleChange({
  actorRole,
  targetRole,
  nextRole,
  ownerCount
}: MemberRoleChangeCheckInput): MemberGuardResult {
  if (targetRole === 'owner' && actorRole !== 'owner') {
    return { ok: false, statusCode: 403, error: 'Only workspace owners can change an owner role' }
  }

  if (nextRole === undefined || nextRole === targetRole) {
    return { ok: true }
  }

  if (nextRole === 'owner' && actorRole !== 'owner') {
    return { ok: false, statusCode: 403, error: 'Only workspace owners can assign the owner role' }
  }

  if (targetRole === 'owner' && nextRole !== 'owner' && ownerCount <= 1) {
    return { ok: false, statusCode: 409, error: 'Workspace must have at least one owner' }
  }

  return { ok: true }
}

export interface MemberRemovalCheckInput {
  actorRole: WorkspaceRole
  actorUserId: string
  targetRole: WorkspaceRole
  targetUserId: string
  ownerCount: number
}

/**
 * Pure permission & last-owner guard for removing a member or leaving a workspace.
 */
export function validateMemberRemoval({
  actorRole,
  actorUserId,
  targetRole,
  targetUserId,
  ownerCount
}: MemberRemovalCheckInput): MemberGuardResult {
  const isSelf = actorUserId === targetUserId

  if (!isSelf) {
    if (!hasMinimumRole({ role: actorRole, required: 'admin' })) {
      return { ok: false, statusCode: 403, error: 'Admin role required to remove members' }
    }
    if (targetRole === 'owner' && actorRole !== 'owner') {
      return { ok: false, statusCode: 403, error: 'Only workspace owners can remove another owner' }
    }
  }

  if (targetRole === 'owner' && ownerCount <= 1) {
    return { ok: false, statusCode: 409, error: 'Workspace must have at least one owner' }
  }

  return { ok: true }
}

async function loadWorkspaceDetailInTx(
  tx: DbTransaction,
  workspaceId: string,
  role: WorkspaceRole
): Promise<WorkspaceDetailDto['workspace'] | null> {
  const [row] = await tx
    .select({
      id: workspaces.id,
      slug: workspaces.slug,
      name: workspaces.name,
      planTier: workspaces.planTier,
      retentionDays: workspaces.retentionDays,
      customDomain: workspaces.customDomain,
      settingsJson: workspaces.settingsJson,
      businessHoursJson: workspaces.businessHoursJson,
      oooEnabled: workspaces.oooEnabled,
      oooMessageMarkdown: workspaces.oooMessageMarkdown,
      autoResolveMinutes: workspaces.autoResolveMinutes,
      whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy,
      logoUrl: workspaces.logoUrl,
      prechatConfigJson: workspaces.prechatConfigJson,
      createdAt: workspaces.createdAt,
      updatedAt: workspaces.updatedAt
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)

  if (!row) return null

  const [memberCountRow] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, workspaceId))

  const [teamCountRow] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(teams)
    .where(eq(teams.workspaceId, workspaceId))

  return {
    id: toPublicId('workspace', row.id),
    slug: row.slug,
    name: row.name,
    role,
    planTier: row.planTier,
    retentionDays: row.retentionDays,
    customDomain: row.customDomain,
    settings: {
      brandColor: row.settingsJson.brandColor ?? DEFAULT_BRAND_COLOR,
      defaultLocale: row.settingsJson.defaultLocale ?? 'en',
      timezone: row.settingsJson.timezone ?? 'UTC',
      launcherText: row.settingsJson.launcherText ?? null,
      widgetPosition: row.settingsJson.widgetPosition === 'left' ? 'left' : 'right',
      widgetVisibility: normalizeWidgetVisibility(row.settingsJson.widgetVisibility)
    },
    businessHours: row.businessHoursJson ?? null,
    oooEnabled: row.oooEnabled,
    oooMessageMarkdown: row.oooMessageMarkdown ?? null,
    autoResolveMinutes: row.autoResolveMinutes ?? null,
    whiteLabelHidePoweredBy: row.whiteLabelHidePoweredBy,
    logoUrl: row.logoUrl,
    prechatConfig: row.prechatConfigJson,
    memberCount: Number(memberCountRow?.total ?? 0),
    teamCount: Number(teamCountRow?.total ?? 0),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

async function loadTeamSummaryInTx(
  tx: DbTransaction,
  workspaceId: string,
  teamId: string
): Promise<TeamSummary | null> {
  const [row] = await tx
    .select({
      id: teams.id,
      workspaceId: teams.workspaceId,
      slug: teams.slug,
      name: teams.name,
      routingMode: teams.routingMode,
      createdAt: teams.createdAt
    })
    .from(teams)
    .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, teamId)))
    .limit(1)

  if (!row) return null

  const memberRows = await tx
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.teamId, teamId)))

  return {
    id: toPublicId('team', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    slug: row.slug,
    name: row.name,
    routingMode: row.routingMode as TeamRoutingMode,
    memberIds: memberRows.map((member) => toPublicId('user', member.userId)),
    createdAt: row.createdAt.toISOString()
  }
}

function escapeLikePrefix(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&')
}

export type GetWorkspaceDetailResult =
  { ok: true; data: WorkspaceDetailDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function getWorkspaceDetail({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<GetWorkspaceDetailResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const workspace = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
    loadWorkspaceDetailInTx(tx, workspaceId, access.role)
  )

  if (!workspace) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  return { ok: true, data: { workspace } }
}

export type UpdateWorkspaceResult =
  { ok: true; data: WorkspaceDetailDto } | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function updateWorkspaceSettings({
  dbClients,
  env,
  storageDriver,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  env?:
    | (Pick<AppEnv, 'APP_URL' | 'PLATFORM_URL' | 'ADMIN_URL'> &
        Partial<Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>>)
    | undefined
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  userId: string
  input: UpdateWorkspaceInput
}): Promise<UpdateWorkspaceResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  if (input.customDomain && env?.SUBIZA_DEPLOYMENT_MODE) {
    const allowed = await workspaceHasFeature({
      dbClients,
      workspaceId,
      env: {
        SUBIZA_DEPLOYMENT_MODE: env.SUBIZA_DEPLOYMENT_MODE,
        ADMIN_ALLOWLIST_EMAILS: env.ADMIN_ALLOWLIST_EMAILS ?? ''
      },
      feature: 'customHelpCenterDomain'
    })
    if (!allowed) {
      return { ok: false, statusCode: 403, error: featureError('customHelpCenterDomain') }
    }
  }
  if (input.whiteLabelHidePoweredBy === true && env?.SUBIZA_DEPLOYMENT_MODE) {
    const allowed = await workspaceHasFeature({
      dbClients,
      workspaceId,
      env: {
        SUBIZA_DEPLOYMENT_MODE: env.SUBIZA_DEPLOYMENT_MODE,
        ADMIN_ALLOWLIST_EMAILS: env.ADMIN_ALLOWLIST_EMAILS ?? ''
      },
      feature: 'whiteLabel'
    })
    if (!allowed) {
      return { ok: false, statusCode: 403, error: featureError('whiteLabel') }
    }
  }

  if (input.customDomain && env) {
    const reservedHosts = new Set(
      [env.APP_URL, env.PLATFORM_URL, env.ADMIN_URL].map((raw) =>
        new URL(raw).host.split(':')[0]?.toLowerCase()
      )
    )
    if (reservedHosts.has(input.customDomain.trim().toLowerCase())) {
      return { ok: false, statusCode: 409, error: 'Custom domain cannot match a platform host' }
    }
  }

  try {
    const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [current] = await tx
        .select({
          id: workspaces.id,
          slug: workspaces.slug,
          logoUrl: workspaces.logoUrl,
          settingsJson: workspaces.settingsJson
        })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1)

      if (!current) return { kind: 'not_found' as const }

      if (input.slug !== undefined && input.slug !== current.slug) {
        const available = await isWorkspaceSlugAvailable({ dbClients, slug: input.slug })
        if (!available) {
          return { kind: 'slug_conflict' as const }
        }
      }

      const nextSettings = input.settings
        ? {
            ...current.settingsJson,
            ...(input.settings.brandColor !== undefined
              ? { brandColor: input.settings.brandColor }
              : {}),
            ...(input.settings.defaultLocale !== undefined
              ? { defaultLocale: input.settings.defaultLocale }
              : {}),
            ...(input.settings.timezone !== undefined ? { timezone: input.settings.timezone } : {}),
            // Empty/whitespace launcher text clears the override so the widget
            // falls back to the localized default; JSONB serialization drops
            // undefined keys, effectively removing the setting.
            ...(input.settings.launcherText !== undefined
              ? { launcherText: input.settings.launcherText.trim() || undefined }
              : {}),
            ...(input.settings.widgetPosition !== undefined
              ? { widgetPosition: input.settings.widgetPosition }
              : {}),
            ...(input.settings.widgetVisibility !== undefined
              ? { widgetVisibility: normalizeWidgetVisibility(input.settings.widgetVisibility) }
              : {})
          }
        : undefined

      await tx
        .update(workspaces)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
          ...(input.customDomain !== undefined ? { customDomain: input.customDomain } : {}),
          ...(nextSettings !== undefined ? { settingsJson: nextSettings } : {}),
          ...(input.businessHours !== undefined ? { businessHoursJson: input.businessHours } : {}),
          ...(input.oooEnabled !== undefined ? { oooEnabled: input.oooEnabled } : {}),
          ...(input.oooMessageMarkdown !== undefined
            ? { oooMessageMarkdown: input.oooMessageMarkdown }
            : {}),
          ...(input.autoResolveMinutes !== undefined
            ? { autoResolveMinutes: input.autoResolveMinutes }
            : {}),
          ...(input.whiteLabelHidePoweredBy !== undefined
            ? { whiteLabelHidePoweredBy: input.whiteLabelHidePoweredBy }
            : {}),
          ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
          ...(input.prechatConfig !== undefined
            ? { prechatConfigJson: JSON.parse(JSON.stringify(input.prechatConfig)) }
            : {}),
          updatedAt: new Date()
        })
        .where(eq(workspaces.id, workspaceId))

      const changedFields = Object.keys(input)
      if (changedFields.length > 0) {
        await tx.insert(auditLogs).values({
          id: generateUuidV7(),
          workspaceId,
          actorUserId: userId,
          action: 'workspace.updated',
          targetType: 'workspace',
          targetId: workspaceId,
          metadataJson: {
            fields: changedFields,
            ...(input.slug !== undefined ? { slug: input.slug } : {})
          }
        })
      }

      const detail = await loadWorkspaceDetailInTx(tx, workspaceId, access.role)
      if (!detail) return { kind: 'not_found' as const }
      return {
        kind: 'updated' as const,
        workspace: detail,
        previousLogoUrl: current.logoUrl
      }
    })

    if (result.kind === 'not_found') {
      return { ok: false, statusCode: 404, error: 'Workspace not found' }
    }
    if (result.kind === 'slug_conflict') {
      return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
    }

    // Best-effort cleanup when a managed uploaded logo is cleared or replaced by a different URL.
    if (storageDriver && input.logoUrl !== undefined && input.logoUrl !== result.previousLogoUrl) {
      const staleKey = extractManagedWorkspaceLogoKey({
        logoUrl: result.previousLogoUrl,
        workspaceId
      })
      if (staleKey) {
        await storageDriver.deleteObject(staleKey).catch(() => undefined)
      }
    }

    return { ok: true, data: { workspace: result.workspace } }
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      const msg = error instanceof Error ? error.message : ''
      if (msg.includes('custom_domain')) {
        return { ok: false, statusCode: 409, error: 'Custom domain is already in use' }
      }
      if (msg.includes('slug')) {
        return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
      }
      return { ok: false, statusCode: 409, error: 'Workspace value conflicts with another record' }
    }
    throw error
  }
}

export type UploadWorkspaceLogoResult =
  | { ok: true; data: WorkspaceDetailDto }
  | { ok: false; statusCode: 403 | 404 | 422 | 500; error: string }

/**
 * Validates and stores an uploaded workspace live chat icon, updates `workspaces.logoUrl`
 * to its public immutable URL, and removes any previously uploaded managed logo object.
 */
export async function uploadWorkspaceLogo({
  dbClients,
  env,
  storageDriver,
  workspaceId,
  userId,
  file
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'APP_URL'>
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  userId: string
  file: File
}): Promise<UploadWorkspaceLogoResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }
  if (!storageDriver) {
    return { ok: false, statusCode: 500, error: 'Storage driver is not configured' }
  }

  const stored = await storeWorkspaceLogoFile({ storageDriver, workspaceId, file })
  if (!stored.ok) {
    return { ok: false, statusCode: 422, error: stored.error }
  }

  const nextLogoUrl = buildWorkspaceLogoPublicUrl({
    appUrl: env.APP_URL,
    workspaceId,
    filename: stored.filename
  })

  try {
    const outcome = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [current] = await tx
        .select({ id: workspaces.id, logoUrl: workspaces.logoUrl })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1)

      if (!current) return { kind: 'not_found' as const }

      await tx
        .update(workspaces)
        .set({ logoUrl: nextLogoUrl, updatedAt: new Date() })
        .where(eq(workspaces.id, workspaceId))

      await tx.insert(auditLogs).values({
        id: generateUuidV7(),
        workspaceId,
        actorUserId: userId,
        action: 'workspace.updated',
        targetType: 'workspace',
        targetId: workspaceId,
        metadataJson: { fields: ['logoUrl'], uploaded: true }
      })

      const detail = await loadWorkspaceDetailInTx(tx, workspaceId, access.role)
      if (!detail) return { kind: 'not_found' as const }
      return {
        kind: 'updated' as const,
        workspace: detail,
        previousLogoUrl: current.logoUrl
      }
    })

    if (outcome.kind === 'not_found') {
      await storageDriver.deleteObject(stored.storageKey).catch(() => undefined)
      return { ok: false, statusCode: 404, error: 'Workspace not found' }
    }

    const previousKey = extractManagedWorkspaceLogoKey({
      logoUrl: outcome.previousLogoUrl,
      workspaceId
    })
    if (previousKey && previousKey !== stored.storageKey) {
      await storageDriver.deleteObject(previousKey).catch(() => undefined)
    }

    return { ok: true, data: { workspace: outcome.workspace } }
  } catch (error) {
    await storageDriver.deleteObject(stored.storageKey).catch(() => undefined)
    throw error
  }
}

export type DeleteWorkspaceResult =
  { ok: true } | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function verifyWorkspaceCustomDomain({
  dbClients,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  env: AppEnv
  workspaceId: string
  userId: string
}): Promise<
  | { ok: true; data: { verified: true; domain: string } }
  | { ok: false; statusCode: 403 | 404 | 422; error: string }
> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings',
    env
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId,
      env,
      feature: 'customHelpCenterDomain'
    }))
  ) {
    return { ok: false, statusCode: 403, error: featureError('customHelpCenterDomain') }
  }
  const [ws] = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
    tx
      .select({ customDomain: workspaces.customDomain })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
  )
  if (!ws) return { ok: false, statusCode: 404, error: 'Workspace not found' }
  if (!ws.customDomain) {
    return { ok: false, statusCode: 422, error: 'Configure a custom domain before verifying DNS' }
  }
  const domain = ws.customDomain.toLowerCase()
  const expectedTarget = new URL(env.APP_URL).hostname.toLowerCase()
  const expectedTxt = `subiza-verify=${workspaceId}`
  let verified = false
  try {
    const cnames = await resolveCname(domain)
    if (cnames.some((target) => target.replace(/\.$/, '').toLowerCase() === expectedTarget)) {
      verified = true
    }
  } catch {
    // Fall back to TXT record verification.
  }
  if (!verified) {
    try {
      const txts = await resolveTxt(domain)
      if (txts.some((chunks) => chunks.join('').trim() === expectedTxt)) {
        verified = true
      }
    } catch {
      verified = false
    }
  }
  if (!verified) {
    return {
      ok: false,
      statusCode: 422,
      error: `DNS record not verified yet. Point a CNAME from ${domain} to ${expectedTarget}, or add a TXT record "${expectedTxt}".`
    }
  }
  return { ok: true, data: { verified: true, domain } }
}

export async function deleteWorkspace({
  dbClients,
  env,
  storageDriver,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  userId: string
}): Promise<DeleteWorkspaceResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'owner'
  })
  if (!access) {
    return { ok: false, statusCode: 403, error: 'Owner role required to delete a workspace' }
  }

  const outcome = await dbClients.adminDb.transaction(async (tx) => {
    if (env.SUBIZA_DEPLOYMENT_MODE === 'self-hosted') {
      // Serialize concurrent deletes so self-hosted instances never drop to 0 workspaces.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(782492003)`)
      const [countRow] = await tx.select({ total: sql<number>`count(*)::int` }).from(workspaces)
      if (Number(countRow?.total ?? 0) <= 1) {
        return { kind: 'last_workspace' as const }
      }
    }

    const attachmentRows = storageDriver
      ? await tx
          .select({ storageKey: attachments.storageKey })
          .from(attachments)
          .where(eq(attachments.workspaceId, workspaceId))
      : []

    const [row] = await tx
      .delete(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .returning({ id: workspaces.id, logoUrl: workspaces.logoUrl })

    if (!row) return { kind: 'not_found' as const }
    const managedLogoKey = extractManagedWorkspaceLogoKey({
      logoUrl: row.logoUrl,
      workspaceId
    })
    return {
      kind: 'deleted' as const,
      storageKeys: [
        ...attachmentRows.map((item) => item.storageKey),
        ...(managedLogoKey ? [managedLogoKey] : [])
      ]
    }
  })

  if (outcome.kind === 'last_workspace') {
    return {
      ok: false,
      statusCode: 409,
      error: 'Cannot delete the only workspace on a self-hosted instance'
    }
  }
  if (outcome.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Workspace not found' }
  }

  if (storageDriver) {
    for (const key of outcome.storageKeys) {
      await storageDriver.deleteObject(key).catch(() => undefined)
    }
  }

  return { ok: true }
}

export type HmacSecretResult =
  { ok: true; data: HmacSecretDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function getWorkspaceHmacSecret({
  dbClients,
  keyConfig,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  userId: string
}): Promise<HmacSecretResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .select({ hmacSecretEncrypted: workspaces.hmacSecretEncrypted })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    return ws ?? null
  })

  if (!row) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  const secret = decryptSecret({
    ciphertext: row.hmacSecretEncrypted,
    workspaceId,
    keyConfig
  })

  return { ok: true, data: { secret } }
}

export async function rotateWorkspaceHmacSecret({
  dbClients,
  keyConfig,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  userId: string
}): Promise<HmacSecretResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const nextSecret = randomBytes(32).toString('hex')
  const hmacSecretEncrypted = encryptSecret({
    plaintext: nextSecret,
    workspaceId,
    keyConfig
  })

  const updated = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .update(workspaces)
      .set({ hmacSecretEncrypted, updatedAt: new Date() })
      .where(eq(workspaces.id, workspaceId))
      .returning({ id: workspaces.id })

    if (!ws) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: 'workspace.hmac_secret_rotated',
      targetType: 'workspace',
      targetId: workspaceId,
      metadataJson: {}
    })

    return ws
  })

  if (!updated) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  return { ok: true, data: { secret: nextSecret } }
}

export type ListTeamsResult =
  { ok: true; data: WorkspaceTeamsDto } | { ok: false; statusCode: 403; error: string }

export async function listWorkspaceTeams({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<ListTeamsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const { teamRows, membershipRows } = await withWorkspace(
    { db: dbClients.appDb, workspaceId },
    async (tx) => {
      const [loadedTeams, loadedMembers] = await Promise.all([
        tx
          .select({
            id: teams.id,
            workspaceId: teams.workspaceId,
            slug: teams.slug,
            name: teams.name,
            routingMode: teams.routingMode,
            createdAt: teams.createdAt
          })
          .from(teams)
          .where(eq(teams.workspaceId, workspaceId))
          .orderBy(asc(teams.createdAt)),
        tx
          .select({
            teamId: teamMembers.teamId,
            userId: teamMembers.userId
          })
          .from(teamMembers)
          .where(eq(teamMembers.workspaceId, workspaceId))
      ])
      return { teamRows: loadedTeams, membershipRows: loadedMembers }
    }
  )

  const membersByTeam = new Map<string, string[]>()
  for (const row of membershipRows) {
    const existing = membersByTeam.get(row.teamId) ?? []
    existing.push(toPublicId('user', row.userId))
    membersByTeam.set(row.teamId, existing)
  }

  return {
    ok: true,
    data: {
      teams: teamRows.map((row) => ({
        id: toPublicId('team', row.id),
        workspaceId: toPublicId('workspace', row.workspaceId),
        slug: row.slug,
        name: row.name,
        routingMode: row.routingMode as TeamRoutingMode,
        memberIds: membersByTeam.get(row.id) ?? [],
        createdAt: row.createdAt.toISOString()
      }))
    }
  }
}

export type CreateTeamResult =
  | { ok: true; data: CreateTeamDto }
  | { ok: false; statusCode: 403 | 409 | 422 | 500; error: string }

export async function createWorkspaceTeam({
  dbClients,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  env?: TeamEntitlementEnv | undefined
  workspaceId: string
  userId: string
  input: CreateTeamBody
}): Promise<CreateTeamResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required to create teams' }

  if (input.routingMode !== 'manual') {
    const denied = await teamRoutingDenied({ dbClients, workspaceId, env })
    if (denied) return denied
  }

  const slug = input.slug ?? toSlug(input.name)
  if (slug.length < 2) {
    return {
      ok: false,
      statusCode: 422,
      error: 'Team slug must be at least 2 alphanumeric characters'
    }
  }

  const teamId = generateUuidV7()
  try {
    const created = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [team] = await tx
        .insert(teams)
        .values({
          id: teamId,
          workspaceId,
          slug,
          name: input.name,
          routingMode: input.routingMode
        })
        .returning({
          id: teams.id,
          workspaceId: teams.workspaceId,
          slug: teams.slug,
          name: teams.name,
          routingMode: teams.routingMode,
          createdAt: teams.createdAt
        })

      await tx.insert(auditLogs).values({
        id: generateUuidV7(),
        workspaceId,
        actorUserId: userId,
        action: 'team.created',
        targetType: 'team',
        targetId: teamId,
        metadataJson: { slug, routingMode: input.routingMode }
      })

      return team ?? null
    })

    if (!created) return { ok: false, statusCode: 500, error: 'Failed to create team' }

    return {
      ok: true,
      data: {
        team: {
          id: toPublicId('team', created.id),
          workspaceId: toPublicId('workspace', created.workspaceId),
          slug: created.slug,
          name: created.name,
          routingMode: created.routingMode as TeamRoutingMode,
          memberIds: [],
          createdAt: created.createdAt.toISOString()
        }
      }
    }
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false, statusCode: 409, error: 'A team with this slug already exists' }
    }
    throw error
  }
}

export type TeamMutationResult =
  { ok: true; data: TeamDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function updateWorkspaceTeam({
  dbClients,
  env,
  workspaceId,
  teamId,
  userId,
  input
}: {
  dbClients: DbClients
  env?: TeamEntitlementEnv | undefined
  workspaceId: string
  teamId: string
  userId: string
  input: UpdateTeamBody
}): Promise<TeamMutationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required to update teams' }

  if (input.routingMode !== undefined && input.routingMode !== 'manual') {
    const denied = await teamRoutingDenied({ dbClients, workspaceId, env })
    if (denied) return denied
  }

  const updated = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .update(teams)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.routingMode !== undefined ? { routingMode: input.routingMode } : {}),
        updatedAt: new Date()
      })
      .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, teamId)))
      .returning({ id: teams.id })

    if (!row) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: 'team.updated',
      targetType: 'team',
      targetId: teamId,
      metadataJson: { fields: Object.keys(input) }
    })

    return loadTeamSummaryInTx(tx, workspaceId, teamId)
  })

  if (!updated) return { ok: false, statusCode: 404, error: 'Team not found' }
  return { ok: true, data: { team: updated } }
}

export type DeleteTeamResult = { ok: true } | { ok: false; statusCode: 403 | 404; error: string }

export async function deleteWorkspaceTeam({
  dbClients,
  workspaceId,
  teamId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  teamId: string
  userId: string
}): Promise<DeleteTeamResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required to delete teams' }

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .delete(teams)
      .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, teamId)))
      .returning({ id: teams.id, name: teams.name, slug: teams.slug })

    if (!row) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: 'team.deleted',
      targetType: 'team',
      targetId: teamId,
      metadataJson: { name: row.name, slug: row.slug }
    })

    return row
  })

  if (!deleted) return { ok: false, statusCode: 404, error: 'Team not found' }
  return { ok: true }
}

export async function addTeamMember({
  dbClients,
  workspaceId,
  teamId,
  memberUserId,
  actorUserId
}: {
  dbClients: DbClients
  workspaceId: string
  teamId: string
  memberUserId: string
  actorUserId: string
}): Promise<TeamMutationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) {
    return { ok: false, statusCode: 403, error: 'Admin role required to manage team members' }
  }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [teamRow] = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, teamId)))
      .limit(1)
    if (!teamRow) return { kind: 'team_not_found' as const }

    const [membership] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, memberUserId)
        )
      )
      .limit(1)
    if (!membership) return { kind: 'member_not_found' as const }

    const inserted = await tx
      .insert(teamMembers)
      .values({
        id: generateUuidV7(),
        workspaceId,
        teamId,
        userId: memberUserId
      })
      .onConflictDoNothing({
        target: [teamMembers.workspaceId, teamMembers.teamId, teamMembers.userId]
      })
      .returning({ id: teamMembers.id })

    if (inserted.length > 0) {
      await tx.insert(auditLogs).values({
        id: generateUuidV7(),
        workspaceId,
        actorUserId,
        action: 'team.member_added',
        targetType: 'team',
        targetId: teamId,
        metadataJson: { userId: toPublicId('user', memberUserId) }
      })
    }

    const summary = await loadTeamSummaryInTx(tx, workspaceId, teamId)
    return summary ? { kind: 'ok' as const, team: summary } : { kind: 'team_not_found' as const }
  })

  if (result.kind === 'team_not_found') {
    return { ok: false, statusCode: 404, error: 'Team not found' }
  }
  if (result.kind === 'member_not_found') {
    return { ok: false, statusCode: 404, error: 'User is not a member of this workspace' }
  }
  return { ok: true, data: { team: result.team } }
}

export async function removeTeamMember({
  dbClients,
  workspaceId,
  teamId,
  memberUserId,
  actorUserId
}: {
  dbClients: DbClients
  workspaceId: string
  teamId: string
  memberUserId: string
  actorUserId: string
}): Promise<TeamMutationResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) {
    return { ok: false, statusCode: 403, error: 'Admin role required to manage team members' }
  }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [teamRow] = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, teamId)))
      .limit(1)
    if (!teamRow) return { kind: 'team_not_found' as const }

    const removed = await tx
      .delete(teamMembers)
      .where(
        and(
          eq(teamMembers.workspaceId, workspaceId),
          eq(teamMembers.teamId, teamId),
          eq(teamMembers.userId, memberUserId)
        )
      )
      .returning({ id: teamMembers.id })

    if (removed.length > 0) {
      await tx.insert(auditLogs).values({
        id: generateUuidV7(),
        workspaceId,
        actorUserId,
        action: 'team.member_removed',
        targetType: 'team',
        targetId: teamId,
        metadataJson: { userId: toPublicId('user', memberUserId) }
      })
    }

    const summary = await loadTeamSummaryInTx(tx, workspaceId, teamId)
    return summary ? { kind: 'ok' as const, team: summary } : { kind: 'team_not_found' as const }
  })

  if (result.kind === 'team_not_found') {
    return { ok: false, statusCode: 404, error: 'Team not found' }
  }
  return { ok: true, data: { team: result.team } }
}

export type ListWorkspaceMembersResult =
  { ok: true; data: WorkspaceMembersDto } | { ok: false; statusCode: 403; error: string }

export async function listWorkspaceMembers({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<ListWorkspaceMembersResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select({
        userId: workspaceMembers.userId,
        name: users.name,
        email: users.email,
        role: workspaceMembers.role,
        customRoleId: workspaceMembers.customRoleId,
        presenceStatus: workspaceMembers.presenceStatus,
        maxConcurrentChats: workspaceMembers.maxConcurrentChats,
        createdAt: workspaceMembers.createdAt
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(users.name))
  })

  return {
    ok: true,
    data: {
      members: rows.map((row) => ({
        userId: toPublicId('user', row.userId),
        name: row.name,
        email: row.email,
        role: row.role as WorkspaceRole,
        customRoleId: row.customRoleId,
        presenceStatus: row.presenceStatus as PresenceStatus,
        maxConcurrentChats: row.maxConcurrentChats,
        createdAt: row.createdAt.toISOString()
      }))
    }
  }
}

export interface WorkspaceEntitlementsDto {
  deploymentMode: 'cloud' | 'self-hosted'
  planTier: string
  status: string
  seatLimit: number | null
  seatsUsed: number
  monthlyConversationLimit: number | null
  conversationsStarted: number
  overQuotaConversations: number
  monthlyAiCredits: number
  aiCreditBalance: number
  isPlatformAdminExempt: boolean
  eeEnabled: boolean
  features: Record<PlanFeatureKey, boolean>
}

export async function getWorkspaceEntitlements({
  dbClients,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  env: AppEnv
  workspaceId: string
  userId: string
}): Promise<
  { ok: true; data: WorkspaceEntitlementsDto } | { ok: false; statusCode: 403; error: string }
> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    env
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  const month = currentUtcMonth()

  const [seatsUsed, usageRow, subRow] = await Promise.all([
    countWorkspaceMembers({ db: dbClients.adminDb, workspaceId }),
    dbClients.adminDb
      .select({
        conversationsStarted: workspaceUsageMonthly.conversationsStarted,
        overQuotaConversations: workspaceUsageMonthly.overQuotaConversations
      })
      .from(workspaceUsageMonthly)
      .where(
        and(
          eq(workspaceUsageMonthly.workspaceId, workspaceId),
          eq(workspaceUsageMonthly.month, month)
        )
      )
      .limit(1),
    dbClients.adminDb
      .select({ aiCreditBalance: workspaceSubscriptions.aiCreditBalance })
      .from(workspaceSubscriptions)
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
      .limit(1)
  ])

  const features = Object.fromEntries(
    PLAN_FEATURE_KEYS.map((key) => [key, entitlementHasFeature(entitlement, key)])
  ) as Record<PlanFeatureKey, boolean>

  return {
    ok: true,
    data: {
      deploymentMode: entitlement.deploymentMode,
      planTier: entitlement.planTier,
      status: entitlement.status,
      seatLimit: entitlement.seatLimit,
      seatsUsed,
      monthlyConversationLimit: entitlement.monthlyConversationLimit,
      conversationsStarted: usageRow[0]?.conversationsStarted ?? 0,
      overQuotaConversations: usageRow[0]?.overQuotaConversations ?? 0,
      monthlyAiCredits: entitlement.monthlyAiCredits,
      aiCreditBalance: subRow[0]?.aiCreditBalance ?? 0,
      isPlatformAdminExempt: entitlement.isPlatformAdminExempt,
      eeEnabled: entitlement.eeEnabled,
      features
    }
  }
}

export type UpdateWorkspaceMemberResult =
  { ok: true; data: MemberDto } | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function updateWorkspaceMember({
  dbClients,
  workspaceId,
  memberUserId,
  actorUserId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  memberUserId: string
  actorUserId: string
  input: UpdateMemberBody
}): Promise<UpdateWorkspaceMemberResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [target] = await tx
      .select({
        id: workspaceMembers.id,
        userId: workspaceMembers.userId,
        role: workspaceMembers.role,
        presenceStatus: workspaceMembers.presenceStatus,
        maxConcurrentChats: workspaceMembers.maxConcurrentChats,
        createdAt: workspaceMembers.createdAt,
        name: users.name,
        email: users.email
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, memberUserId)
        )
      )
      .limit(1)

    if (!target) return { kind: 'not_found' as const }

    // Lock owner rows FOR UPDATE so concurrent demotions cannot leave 0 owners.
    const ownerRows = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')))
      .for('update')

    const guard = validateMemberRoleChange({
      actorRole: access.role,
      actorUserId,
      targetRole: target.role as WorkspaceRole,
      targetUserId: memberUserId,
      nextRole: input.role,
      ownerCount: ownerRows.length
    })
    if (!guard.ok) return { kind: 'guard_error' as const, guard }

    const [updated] = await tx
      .update(workspaceMembers)
      .set({
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.maxConcurrentChats !== undefined
          ? { maxConcurrentChats: input.maxConcurrentChats }
          : {}),
        updatedAt: new Date()
      })
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, memberUserId)
        )
      )
      .returning({
        role: workspaceMembers.role,
        presenceStatus: workspaceMembers.presenceStatus,
        maxConcurrentChats: workspaceMembers.maxConcurrentChats,
        createdAt: workspaceMembers.createdAt
      })

    if (!updated) return { kind: 'not_found' as const }

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId,
      action: 'workspace.member_updated',
      targetType: 'user',
      targetId: memberUserId,
      metadataJson: {
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.maxConcurrentChats !== undefined
          ? { maxConcurrentChats: input.maxConcurrentChats }
          : {})
      }
    })

    const member: WorkspaceMemberSummaryDto = {
      userId: toPublicId('user', target.userId),
      name: target.name,
      email: target.email,
      role: updated.role as WorkspaceRole,
      presenceStatus: updated.presenceStatus as PresenceStatus,
      maxConcurrentChats: updated.maxConcurrentChats,
      createdAt: updated.createdAt.toISOString()
    }
    return { kind: 'ok' as const, member }
  })

  if (result.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Workspace member not found' }
  }
  if (result.kind === 'guard_error') {
    return result.guard
  }
  return { ok: true, data: { member: result.member } }
}

export type RemoveWorkspaceMemberResult =
  { ok: true } | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function removeWorkspaceMember({
  dbClients,
  workspaceId,
  memberUserId,
  actorUserId
}: {
  dbClients: DbClients
  workspaceId: string
  memberUserId: string
  actorUserId: string
}): Promise<RemoveWorkspaceMemberResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId: actorUserId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [target] = await tx
      .select({
        userId: workspaceMembers.userId,
        role: workspaceMembers.role,
        email: users.email
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, memberUserId)
        )
      )
      .limit(1)

    if (!target) return { kind: 'not_found' as const }

    const ownerRows = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')))
      .for('update')

    const guard = validateMemberRemoval({
      actorRole: access.role,
      actorUserId,
      targetRole: target.role as WorkspaceRole,
      targetUserId: memberUserId,
      ownerCount: ownerRows.length
    })
    if (!guard.ok) return { kind: 'guard_error' as const, guard }

    await tx
      .delete(teamMembers)
      .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.userId, memberUserId)))

    await tx
      .delete(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, memberUserId)
        )
      )

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId,
      action: 'workspace.member_removed',
      targetType: 'user',
      targetId: memberUserId,
      metadataJson: { email: target.email, selfLeave: actorUserId === memberUserId }
    })

    return { kind: 'ok' as const }
  })

  if (result.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Workspace member not found' }
  }
  if (result.kind === 'guard_error') {
    return result.guard
  }
  return { ok: true }
}

export type ListAuditLogsResult =
  { ok: true; data: AuditLogsDto } | { ok: false; statusCode: 403; error: string }

export async function listWorkspaceAuditLogs({
  dbClients,
  workspaceId,
  userId,
  limit,
  actionPrefix
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  limit: number
  actionPrefix?: string | undefined
}): Promise<ListAuditLogsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'settings'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const trimmedPrefix = actionPrefix?.trim()
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const baseCondition = eq(auditLogs.workspaceId, workspaceId)
    const whereClause = trimmedPrefix
      ? and(
          baseCondition,
          sql`${auditLogs.action} LIKE ${`${escapeLikePrefix(trimmedPrefix)}%`} ESCAPE '\\'`
        )
      : baseCondition

    return tx
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        actorUserId: auditLogs.actorUserId,
        actorName: users.name,
        actorEmail: users.email,
        metadataJson: auditLogs.metadataJson,
        createdAt: auditLogs.createdAt
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorUserId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
  })

  return {
    ok: true,
    data: {
      entries: rows.map((row) => ({
        id: row.id,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        actorUserId: row.actorUserId ? toPublicId('user', row.actorUserId) : null,
        actorName: row.actorName ?? null,
        actorEmail: row.actorEmail ?? null,
        metadata: row.metadataJson,
        createdAt: row.createdAt.toISOString()
      }))
    }
  }
}
