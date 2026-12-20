import {
  and,
  customRoles,
  type DbClient,
  type DbTransaction,
  eq,
  inArray,
  or,
  type SQL,
  teamMembers,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type ConversationScope,
  hasMinimumRole,
  isValidUuid,
  planHasFeature,
  resolveCloudPlanTier,
  safeParsePublicId,
  type WorkspaceRole
} from '@subiza/shared'
import { isUserRetainedInWorkspaceTx } from '../../libs/entitlements'

export interface ResolvedMemberPermissions {
  role: WorkspaceRole
  customRoleId: string | null
  customRoleName: string | null
  userId: string
  teamIds: string[]
  conversationScope: ConversationScope
  allowedChannelIds: string[]
  contactsAccess: 'none' | 'read' | 'write'
  reportsAccess: boolean
  kbAccess: 'none' | 'read' | 'write'
  workflowsAccess: boolean
  channelsAccess: boolean
  settingsAccess: boolean
}

function defaultPermissionsForRole(
  role: WorkspaceRole
): Omit<
  ResolvedMemberPermissions,
  'role' | 'customRoleId' | 'customRoleName' | 'userId' | 'teamIds'
> {
  if (role === 'owner' || role === 'admin') {
    return {
      conversationScope: 'all',
      allowedChannelIds: [],
      contactsAccess: 'write',
      reportsAccess: true,
      kbAccess: 'write',
      workflowsAccess: true,
      channelsAccess: true,
      settingsAccess: true
    }
  }
  if (role === 'agent') {
    return {
      conversationScope: 'all',
      allowedChannelIds: [],
      contactsAccess: 'write',
      reportsAccess: true,
      kbAccess: 'write',
      workflowsAccess: false,
      channelsAccess: false,
      settingsAccess: false
    }
  }
  return {
    conversationScope: 'all',
    allowedChannelIds: [],
    contactsAccess: 'read',
    reportsAccess: true,
    kbAccess: 'read',
    workflowsAccess: false,
    channelsAccess: false,
    settingsAccess: false
  }
}

export async function resolveMemberPermissionsInTx({
  tx,
  workspaceId,
  userId,
  requiredRole,
  env
}: {
  tx: DbTransaction
  workspaceId: string
  userId: string
  requiredRole: WorkspaceRole
  env?: Partial<
    Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS' | 'SUBIZA_LICENSE_KEY'>
  >
}): Promise<ResolvedMemberPermissions | null> {
  const deploymentMode = env?.SUBIZA_DEPLOYMENT_MODE ?? process.env.SUBIZA_DEPLOYMENT_MODE
  const adminAllowlistRaw = env?.ADMIN_ALLOWLIST_EMAILS ?? process.env.ADMIN_ALLOWLIST_EMAILS
  const eeEnabled = Boolean(env?.SUBIZA_LICENSE_KEY ?? process.env.SUBIZA_LICENSE_KEY)

  const [membership] = await tx
    .select({
      role: workspaceMembers.role,
      customRoleId: workspaceMembers.customRoleId,
      status: workspaces.status,
      planTier: workspaces.planTier
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
    .limit(1)

  if (membership?.status !== 'active') return null

  const retained = await isUserRetainedInWorkspaceTx({
    tx,
    workspaceId,
    userId,
    planTier: membership.planTier,
    deploymentMode,
    adminAllowlistRaw
  })
  if (!retained) return null

  const role = membership.role as WorkspaceRole
  const memberTeams = await tx
    .select({ teamId: teamMembers.teamId })
    .from(teamMembers)
    .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.userId, userId)))

  const teamIds = memberTeams.map((row) => row.teamId)
  const base = defaultPermissionsForRole(role)

  // Custom roles apply only on licensed self-hosted instances or Cloud Enterprise workspaces.
  const customRolesAllowed =
    deploymentMode === 'cloud'
      ? planHasFeature(resolveCloudPlanTier(membership.planTier), 'customRoles')
      : eeEnabled

  if (!membership.customRoleId || role === 'owner' || !customRolesAllowed) {
    if (!hasMinimumRole({ role, required: requiredRole })) return null
    return {
      role,
      customRoleId: null,
      customRoleName: null,
      userId,
      teamIds,
      ...base
    }
  }

  const [customRole] = await tx
    .select({
      id: customRoles.id,
      name: customRoles.name,
      permissionsJson: customRoles.permissionsJson
    })
    .from(customRoles)
    .where(
      and(eq(customRoles.workspaceId, workspaceId), eq(customRoles.id, membership.customRoleId))
    )
    .limit(1)

  if (!customRole) {
    if (!hasMinimumRole({ role, required: requiredRole })) return null
    return {
      role,
      customRoleId: null,
      customRoleName: null,
      userId,
      teamIds,
      ...base
    }
  }

  const pj = customRole.permissionsJson
  const resolved: ResolvedMemberPermissions = {
    role,
    customRoleId: customRole.id,
    customRoleName: customRole.name,
    userId,
    teamIds,
    conversationScope: pj.conversationScope ?? base.conversationScope,
    allowedChannelIds: Array.isArray(pj.allowedChannelIds) ? pj.allowedChannelIds : [],
    contactsAccess: pj.contactsAccess ?? base.contactsAccess,
    reportsAccess: pj.reportsAccess ?? base.reportsAccess,
    kbAccess: pj.kbAccess ?? base.kbAccess,
    workflowsAccess: pj.workflowsAccess ?? base.workflowsAccess,
    channelsAccess: pj.channelsAccess ?? base.channelsAccess,
    settingsAccess: pj.settingsAccess ?? base.settingsAccess
  }

  // Owners are checked before this branch; for custom-role members, still block viewer escalation to owner.
  if (requiredRole === 'owner') return null
  return resolved
}

export async function resolveMemberPermissions({
  db,
  workspaceId,
  userId,
  requiredRole,
  env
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
}): Promise<ResolvedMemberPermissions | null> {
  return withWorkspace({ db, workspaceId }, (tx) =>
    resolveMemberPermissionsInTx({
      tx,
      workspaceId,
      userId,
      requiredRole,
      ...(env ? { env } : {})
    })
  )
}

export function hasContactsAccess(
  perms: ResolvedMemberPermissions,
  level: 'read' | 'write'
): boolean {
  if (perms.role === 'owner') return true
  if (level === 'read') return perms.contactsAccess === 'read' || perms.contactsAccess === 'write'
  return perms.contactsAccess === 'write'
}

export function hasKbAccess(perms: ResolvedMemberPermissions, level: 'read' | 'write'): boolean {
  if (perms.role === 'owner') return true
  if (level === 'read') return perms.kbAccess === 'read' || perms.kbAccess === 'write'
  return perms.kbAccess === 'write'
}

export function hasWorkflowsAccess(perms: ResolvedMemberPermissions): boolean {
  if (perms.role === 'owner') return true
  return Boolean(perms.workflowsAccess)
}

export function hasChannelsAccess(perms: ResolvedMemberPermissions): boolean {
  if (perms.role === 'owner') return true
  return Boolean(perms.channelsAccess)
}

export function hasSettingsAccess(perms: ResolvedMemberPermissions): boolean {
  if (perms.role === 'owner') return true
  return Boolean(perms.settingsAccess)
}

/**
 * Single centralized SQL visibility predicate shared by conversation list,
 * search, detail, and sync queries so custom-role scopes cannot be bypassed.
 */
export function buildConversationVisibilityFilter(
  perms: Pick<
    ResolvedMemberPermissions,
    'conversationScope' | 'userId' | 'teamIds' | 'allowedChannelIds'
  >,
  cols: {
    assigneeId: Parameters<typeof eq>[0]
    teamId: Parameters<typeof eq>[0]
    channel: Parameters<typeof eq>[0]
  }
): SQL | undefined {
  const filters: SQL[] = []

  if (perms.conversationScope === 'assigned_only') {
    filters.push(eq(cols.assigneeId, perms.userId))
  } else if (perms.conversationScope === 'assigned_or_unassigned') {
    const cond = or(eq(cols.assigneeId, perms.userId), sqlIsNull(cols.assigneeId))
    if (cond) filters.push(cond)
  } else if (perms.conversationScope === 'team') {
    if (perms.teamIds.length > 0) {
      const cond = or(eq(cols.assigneeId, perms.userId), inArray(cols.teamId, perms.teamIds))
      if (cond) filters.push(cond)
    } else {
      filters.push(eq(cols.assigneeId, perms.userId))
    }
  }

  if (perms.allowedChannelIds.length > 0) {
    filters.push(inArray(cols.channel, perms.allowedChannelIds))
  }

  if (filters.length === 0) return undefined
  if (filters.length === 1) return filters[0]
  return and(...filters)
}

function sqlIsNull(col: Parameters<typeof eq>[0]): SQL {
  // Lazy-import free helper via drizzle eq/isNull signature parity
  return isNullExpr(col)
}

import { isNull as isNullExpr } from '@subiza/db'

function normalizeOptionalId(
  entity: 'user' | 'team',
  value: string | null | undefined
): string | null {
  if (!value) return null
  if (isValidUuid(value)) return value.toLowerCase()
  return safeParsePublicId(entity, value)
}

/** Pure in-memory equivalent of `buildConversationVisibilityFilter` for WebSocket & detail checks. */
export function canViewConversation(
  perms: Pick<
    ResolvedMemberPermissions,
    'conversationScope' | 'userId' | 'teamIds' | 'allowedChannelIds'
  >,
  conversation: {
    assigneeId?: string | null | undefined
    teamId?: string | null | undefined
    channel?: string | null | undefined
  }
): boolean {
  if (
    perms.allowedChannelIds.length > 0 &&
    (!conversation.channel || !perms.allowedChannelIds.includes(conversation.channel))
  ) {
    return false
  }

  if (perms.conversationScope === 'all') return true

  const normalizedAssignee = normalizeOptionalId('user', conversation.assigneeId)
  if (normalizedAssignee === perms.userId.toLowerCase()) return true

  if (perms.conversationScope === 'assigned_only') {
    return false
  }
  if (perms.conversationScope === 'assigned_or_unassigned') {
    return normalizedAssignee === null
  }
  if (perms.conversationScope === 'team') {
    const normalizedTeam = normalizeOptionalId('team', conversation.teamId)
    return normalizedTeam !== null && perms.teamIds.some((t) => t.toLowerCase() === normalizedTeam)
  }

  return true
}
