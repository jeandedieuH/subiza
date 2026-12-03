import type { KeyRingConfig } from '@subiza/auth'
import {
  and,
  asc,
  auditLogs,
  type DbClient,
  type DbClients,
  eq,
  teams,
  users,
  withUser,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  generateUuidV7,
  hasMinimumRole,
  type PresenceStatus,
  type SlugAvailabilityResponse,
  type TeamRoutingMode,
  toPublicId,
  type UpdateWorkspaceInput,
  type WorkspaceCreationEligibility,
  type WorkspaceRole,
  workspaceSlugSchema
} from '@subiza/shared'
import type {
  CreateTeamBody,
  CreateTeamDto,
  CreateWorkspaceBody,
  CreateWorkspaceDto,
  WorkspaceDetailDto,
  WorkspaceListDto,
  WorkspaceMembersDto,
  WorkspaceTeamsDto
} from './model'
import {
  isPgUniqueViolation,
  isWorkspaceSlugAvailable,
  provisionWorkspace,
  resolveWorkspaceCreationEligibility
} from './provisioning'

function toSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

export async function requireWorkspaceAccess({
  db,
  workspaceId,
  userId,
  requiredRole
}: {
  db: DbClient
  workspaceId: string
  userId: string
  requiredRole: WorkspaceRole
}): Promise<{ role: WorkspaceRole } | null> {
  return withWorkspace({ db, workspaceId }, async (tx) => {
    const [membership] = await tx
      .select({ role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId))
      )
      .limit(1)

    if (!membership) return null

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
  | { ok: true; data: CreateWorkspaceDto }
  | { ok: false; statusCode: 403 | 409; error: string }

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
  const eligibility = await getWorkspaceCreationEligibility({
    dbClients,
    env,
    userId,
    emailVerified
  })
  if (!eligibility.canCreate) {
    return { ok: false, statusCode: 403, error: eligibility.reason ?? 'Forbidden' }
  }

  const available = await isWorkspaceSlugAvailable({ dbClients, slug: input.slug })
  if (!available) {
    return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
  }

  try {
    const workspace = await provisionWorkspace({
      dbClients,
      keyConfig,
      ownerUserId: userId,
      name: input.name,
      slug: input.slug,
      auditAction: 'workspace.created'
    })
    return { ok: true, data: { workspace } }
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
    }
    throw error
  }
}

export type GetWorkspaceDetailResult =
  | { ok: true; data: WorkspaceDetailDto }
  | { ok: false; statusCode: 403 | 404; error: string }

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

  const workspace = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({
        id: workspaces.id,
        slug: workspaces.slug,
        name: workspaces.name,
        planTier: workspaces.planTier,
        retentionDays: workspaces.retentionDays,
        customDomain: workspaces.customDomain,
        createdAt: workspaces.createdAt
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    return row ?? null
  })

  if (!workspace) return { ok: false, statusCode: 404, error: 'Workspace not found' }

  return {
    ok: true,
    data: {
      workspace: {
        id: toPublicId('workspace', workspace.id),
        slug: workspace.slug,
        name: workspace.name,
        role: access.role,
        planTier: workspace.planTier,
        retentionDays: workspace.retentionDays,
        customDomain: workspace.customDomain,
        createdAt: workspace.createdAt.toISOString()
      }
    }
  }
}

export type UpdateWorkspaceResult =
  | { ok: true; data: WorkspaceDetailDto }
  | { ok: false; statusCode: 403 | 404 | 409; error: string }

export async function updateWorkspaceSettings({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: UpdateWorkspaceInput
}): Promise<UpdateWorkspaceResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  try {
    const updated = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [row] = await tx
        .update(workspaces)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
          ...(input.customDomain !== undefined ? { customDomain: input.customDomain } : {}),
          updatedAt: new Date()
        })
        .where(eq(workspaces.id, workspaceId))
        .returning({
          id: workspaces.id,
          slug: workspaces.slug,
          name: workspaces.name,
          planTier: workspaces.planTier,
          retentionDays: workspaces.retentionDays,
          customDomain: workspaces.customDomain,
          createdAt: workspaces.createdAt
        })
      return row ?? null
    })

    if (!updated) return { ok: false, statusCode: 404, error: 'Workspace not found' }
    return {
      ok: true,
      data: {
        workspace: {
          id: toPublicId('workspace', updated.id),
          slug: updated.slug,
          name: updated.name,
          role: access.role,
          planTier: updated.planTier,
          retentionDays: updated.retentionDays,
          customDomain: updated.customDomain,
          createdAt: updated.createdAt.toISOString()
        }
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('workspaces_custom_domain_unique')) {
      return { ok: false, statusCode: 409, error: 'Custom domain is already in use' }
    }
    throw error
  }
}

export type ListTeamsResult =
  | { ok: true; data: WorkspaceTeamsDto }
  | { ok: false; statusCode: 403; error: string }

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

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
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
      .orderBy(asc(teams.createdAt))
  })

  return {
    ok: true,
    data: {
      teams: rows.map((row) => ({
        id: toPublicId('team', row.id),
        workspaceId: toPublicId('workspace', row.workspaceId),
        slug: row.slug,
        name: row.name,
        routingMode: row.routingMode as TeamRoutingMode,
        createdAt: row.createdAt.toISOString()
      }))
    }
  }
}

export type CreateTeamResult =
  | { ok: true; data: CreateTeamDto }
  | { ok: false; statusCode: 403 | 422 | 500; error: string }

export async function createWorkspaceTeam({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: CreateTeamBody
}): Promise<CreateTeamResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required to create teams' }

  const slug = input.slug ?? toSlug(input.name)
  if (slug.length < 2) {
    return {
      ok: false,
      statusCode: 422,
      error: 'Team slug must be at least 2 alphanumeric characters'
    }
  }

  const teamId = generateUuidV7()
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
        createdAt: created.createdAt.toISOString()
      }
    }
  }
}

export type ListWorkspaceMembersResult =
  | { ok: true; data: WorkspaceMembersDto }
  | { ok: false; statusCode: 403; error: string }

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
        presenceStatus: workspaceMembers.presenceStatus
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
        presenceStatus: row.presenceStatus as PresenceStatus
      }))
    }
  }
}
