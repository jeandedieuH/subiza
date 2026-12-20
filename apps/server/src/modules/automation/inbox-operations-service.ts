import {
  aiAgents,
  and,
  asc,
  assignmentPolicies,
  conversations,
  type DbClients,
  desc,
  eq,
  gte,
  inArray,
  lte,
  or,
  savedViews,
  sql,
  teamMembers,
  teams,
  timelineEvents,
  users,
  withWorkspace,
  workspaceLabels,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AssignmentDistributionMode,
  type AssignmentPolicyDto,
  type AssignmentQueuePriority,
  type AssignmentTargetType,
  generateUuidV7,
  type PresenceStatus,
  type SavedViewDto,
  safeParsePublicId,
  toPublicId,
  type UpsertAssignmentPolicyInput,
  type UpsertSavedViewInput,
  type UpsertWorkspaceLabelInput,
  type WorkspaceLabelDto
} from '@subiza/shared'
import { isWithinBusinessHours, selectNextAssignee } from '@subiza/workflows'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { dispatchAgentNotification } from '../notifications/service'
import { requireWorkspaceAccess } from '../workspaces/service'

function toSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

function normalizeTargetId(
  targetType: AssignmentTargetType,
  value: string | null | undefined
): string | null {
  if (!value) return null
  if (targetType === 'team') return safeParsePublicId('team', value) ?? value
  if (targetType === 'channel') return safeParsePublicId('channelConnection', value) ?? value
  return safeParsePublicId('workspace', value) ?? value
}

function mapPolicyRow(row: typeof assignmentPolicies.$inferSelect): AssignmentPolicyDto {
  const targetType = row.targetType as AssignmentTargetType
  let mappedTargetId: string | null = null
  if (row.targetId) {
    mappedTargetId =
      targetType === 'team'
        ? toPublicId('team', row.targetId)
        : targetType === 'channel'
          ? toPublicId('channelConnection', row.targetId)
          : toPublicId('workspace', row.targetId)
  }

  return {
    id: toPublicId('assignmentPolicy', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    targetType,
    targetId: mappedTargetId,
    distributionMode: row.distributionMode as AssignmentDistributionMode,
    queuePriority: row.queuePriority as AssignmentQueuePriority,
    respectPresence: row.respectPresence,
    respectCapacity: row.respectCapacity,
    fairAssignWindowMinutes: row.fairAssignWindowMinutes ?? null,
    fairAssignCap: row.fairAssignCap ?? null,
    lastAssignedUserId: row.lastAssignedUserId ? toPublicId('user', row.lastAssignedUserId) : null,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapLabelRow(row: typeof workspaceLabels.$inferSelect): WorkspaceLabelDto {
  return {
    id: toPublicId('label', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    colorHex: row.colorHex,
    showInSidebar: row.showInSidebar,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapSavedViewRow(row: typeof savedViews.$inferSelect): SavedViewDto {
  return {
    id: toPublicId('savedView', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    ownerUserId: toPublicId('user', row.ownerUserId),
    visibility: row.visibility as 'personal' | 'workspace',
    name: row.name,
    filters: row.filtersJson,
    sortBy: row.sortBy as SavedViewDto['sortBy'],
    sortDir: row.sortDir as SavedViewDto['sortDir'],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listAssignmentPolicies({
  dbClients,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  env?: AppEnv | undefined
  workspaceId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    env
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' }))
  ) {
    return { ok: false as const, statusCode: 403 as const, error: featureError('teamRouting') }
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(assignmentPolicies)
      .where(eq(assignmentPolicies.workspaceId, workspaceId))
      .orderBy(desc(assignmentPolicies.createdAt))
  )
  return { ok: true as const, policies: rows.map(mapPolicyRow) }
}

export async function upsertAssignmentPolicy({
  dbClients,
  env,
  workspaceId,
  userId,
  policyId,
  input
}: {
  dbClients: DbClients
  env?: AppEnv | undefined
  workspaceId: string
  userId: string
  policyId?: string
  input: UpsertAssignmentPolicyInput
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    env
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' }))
  ) {
    return { ok: false as const, statusCode: 403 as const, error: featureError('teamRouting') }
  }

  const normalizedTargetId = normalizeTargetId(input.targetType, input.targetId)
  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const values = {
      name: input.name,
      targetType: input.targetType,
      targetId: normalizedTargetId,
      distributionMode: input.distributionMode,
      queuePriority: input.queuePriority,
      respectPresence: input.respectPresence,
      respectCapacity: input.respectCapacity,
      fairAssignWindowMinutes: input.fairAssignWindowMinutes ?? null,
      fairAssignCap: input.fairAssignCap ?? null,
      enabled: input.enabled,
      updatedAt: now
    }
    if (policyId) {
      const [updated] = await tx
        .update(assignmentPolicies)
        .set(values)
        .where(
          and(eq(assignmentPolicies.workspaceId, workspaceId), eq(assignmentPolicies.id, policyId))
        )
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(assignmentPolicies)
      .values({ id: generateUuidV7(), workspaceId, ...values, createdAt: now })
      .returning()
    return created
  })

  if (!row)
    return { ok: false as const, statusCode: 404 as const, error: 'Assignment policy not found' }
  return { ok: true as const, policy: mapPolicyRow(row) }
}

export async function deleteAssignmentPolicy({
  dbClients,
  env,
  workspaceId,
  userId,
  policyId
}: {
  dbClients: DbClients
  env?: AppEnv | undefined
  workspaceId: string
  userId: string
  policyId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    env
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' }))
  ) {
    return { ok: false as const, statusCode: 403 as const, error: featureError('teamRouting') }
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(assignmentPolicies)
      .where(
        and(eq(assignmentPolicies.workspaceId, workspaceId), eq(assignmentPolicies.id, policyId))
      )
      .returning({ id: assignmentPolicies.id })
  )
  if (!rows.length) {
    return { ok: false as const, statusCode: 404 as const, error: 'Assignment policy not found' }
  }
  return { ok: true as const }
}

/**
 * Transactionally assigns an unassigned conversation according to an enabled Assignment Policy v2.
 * Locks candidate workspace_members rows (`FOR UPDATE`) in deterministic order so concurrent
 * bursts never exceed `maxConcurrentChats` or `fairAssignCap`.
 */
export async function assignConversationByPolicy({
  dbClients,
  realtimeHub,
  env,
  logger,
  workspaceId,
  conversationId,
  targetType,
  targetId,
  overrideDistributionMode
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  env?: AppEnv | undefined
  logger?: AppLogger | undefined
  workspaceId: string
  conversationId: string
  targetType: AssignmentTargetType
  targetId?: string | null
  overrideDistributionMode?: AssignmentDistributionMode | null | undefined
}): Promise<{ assignedUserId: string | null; policyId: string | null }> {
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'teamRouting' }))
  ) {
    return { assignedUserId: null, policyId: null }
  }
  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv || conv.assigneeId) return null

    const targetPolicies = await tx
      .select()
      .from(assignmentPolicies)
      .where(
        and(
          eq(assignmentPolicies.workspaceId, workspaceId),
          eq(assignmentPolicies.enabled, true),
          targetId
            ? or(
                and(
                  eq(assignmentPolicies.targetType, targetType),
                  eq(assignmentPolicies.targetId, targetId)
                ),
                eq(assignmentPolicies.targetType, 'workspace')
              )
            : eq(assignmentPolicies.targetType, targetType)
        )
      )
      .orderBy(asc(assignmentPolicies.createdAt))

    const candidatePolicy =
      targetPolicies.find(
        (p) => p.targetType === targetType && p.targetId === (targetId ?? null)
      ) ??
      targetPolicies.find((p) => p.targetType === targetType) ??
      targetPolicies[0]

    // Lock either the selected assignment policy row or the team fallback row FOR UPDATE
    // before reading lastAssignedUserId so concurrent bursts alternate strictly.
    let policy: typeof assignmentPolicies.$inferSelect | null = null
    let teamFallback: typeof teams.$inferSelect | null = null
    if (candidatePolicy) {
      const [lockedPolicy] = await tx
        .select()
        .from(assignmentPolicies)
        .where(eq(assignmentPolicies.id, candidatePolicy.id))
        .for('update')
        .limit(1)
      policy = lockedPolicy ?? candidatePolicy
    } else if (targetType === 'team' && targetId) {
      const [lockedTeam] = await tx
        .select()
        .from(teams)
        .where(and(eq(teams.workspaceId, workspaceId), eq(teams.id, targetId)))
        .for('update')
        .limit(1)
      if (
        lockedTeam &&
        (lockedTeam.routingMode === 'round_robin' ||
          lockedTeam.routingMode === 'load_balanced' ||
          overrideDistributionMode === 'round_robin' ||
          overrideDistributionMode === 'balanced')
      ) {
        teamFallback = lockedTeam
      }
    }

    if (!policy && !teamFallback) return null

    const effectivePolicyId = policy?.id ?? null
    const effectiveName = policy
      ? `policy "${policy.name}"`
      : `team "${teamFallback?.name ?? 'Team'}"`
    const effectiveMode = (overrideDistributionMode ??
      policy?.distributionMode ??
      (teamFallback?.routingMode === 'load_balanced'
        ? 'balanced'
        : 'round_robin')) as AssignmentDistributionMode
    const effectiveRespectPresence = policy ? policy.respectPresence : true
    const effectiveRespectCapacity = policy ? policy.respectCapacity : true
    const effectiveFairCap = policy?.fairAssignCap ?? null
    const effectiveFairWindow = policy?.fairAssignWindowMinutes ?? null
    const effectiveLastAssignedUserId = policy
      ? policy.lastAssignedUserId
      : (teamFallback?.lastAssignedUserId ?? null)

    let candidateUserIds: string[] | null = null
    if (targetType === 'team' && targetId) {
      const teamMemberRows = await tx
        .select({ userId: teamMembers.userId })
        .from(teamMembers)
        .where(and(eq(teamMembers.workspaceId, workspaceId), eq(teamMembers.teamId, targetId)))
      candidateUserIds = teamMemberRows.map((m) => m.userId)
      if (candidateUserIds.length === 0)
        return { assignedUserId: null, policyId: effectivePolicyId }
    }

    // Lock candidate workspace_members rows in deterministic userId order before reading loads.
    const memberConditions = [
      eq(workspaceMembers.workspaceId, workspaceId),
      inArray(workspaceMembers.role, ['owner', 'admin', 'agent'])
    ]
    if (candidateUserIds) {
      memberConditions.push(inArray(workspaceMembers.userId, candidateUserIds))
    }

    const lockedMembers = await tx
      .select({
        userId: workspaceMembers.userId,
        presenceStatus: workspaceMembers.presenceStatus,
        maxConcurrentChats: workspaceMembers.maxConcurrentChats
      })
      .from(workspaceMembers)
      .where(and(...memberConditions))
      .orderBy(asc(workspaceMembers.userId))
      .for('update')

    if (lockedMembers.length === 0) return { assignedUserId: null, policyId: effectivePolicyId }

    const memberIds = lockedMembers.map((m) => m.userId)
    const activeRows = await tx
      .select({
        assigneeId: conversations.assigneeId,
        openCount: sql<number>`count(*)::int`
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          inArray(conversations.assigneeId, memberIds),
          inArray(conversations.status, ['open', 'pending_ai'])
        )
      )
      .groupBy(conversations.assigneeId)

    const openCountByUser = new Map<string, number>()
    for (const row of activeRows) {
      if (row.assigneeId) openCountByUser.set(row.assigneeId, Number(row.openCount ?? 0))
    }

    const recentByUser = new Map<string, number>()
    if (effectiveFairCap && effectiveFairWindow) {
      const cutoff = new Date(Date.now() - effectiveFairWindow * 60_000)
      const recentRows = await tx
        .select({
          assigneeId: sql<string>`(${timelineEvents.channelMetaJson}->>'assigneeUuid')`,
          assignCount: sql<number>`count(*)::int`
        })
        .from(timelineEvents)
        .where(
          and(
            eq(timelineEvents.workspaceId, workspaceId),
            eq(timelineEvents.eventType, 'assignment'),
            gte(timelineEvents.createdAt, cutoff)
          )
        )
        .groupBy(sql`(${timelineEvents.channelMetaJson}->>'assigneeUuid')`)

      for (const row of recentRows) {
        if (row.assigneeId) recentByUser.set(row.assigneeId, Number(row.assignCount ?? 0))
      }
    }

    const selected = selectNextAssignee({
      candidates: lockedMembers.map((m) => ({
        userId: m.userId,
        presenceStatus: m.presenceStatus as PresenceStatus,
        maxConcurrentChats: m.maxConcurrentChats,
        activeOpenCount: openCountByUser.get(m.userId) ?? 0,
        recentAssignmentsCount: recentByUser.get(m.userId) ?? 0
      })),
      distributionMode: effectiveMode,
      respectPresence: effectiveRespectPresence,
      respectCapacity: effectiveRespectCapacity,
      fairAssignCap: effectiveFairCap,
      lastAssignedUserId: effectiveLastAssignedUserId
    })

    if (!selected) return { assignedUserId: null, policyId: effectivePolicyId }

    const now = new Date()
    const [assigneeUser] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, selected.userId))
      .limit(1)

    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const assigneeLabel = assigneeUser?.name ?? toPublicId('user', selected.userId)

    const [eventRow] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'system',
        actorId: null,
        actorName: 'Subiza Routing',
        eventType: 'assignment',
        visibility: 'internal',
        bodyMarkdown: `Auto-assigned conversation to ${assigneeLabel} via ${effectiveName}.`,
        channelMetaJson: {
          assigneeId: toPublicId('user', selected.userId),
          assigneeUuid: selected.userId,
          ...(policy ? { policyId: toPublicId('assignmentPolicy', policy.id) } : {}),
          ...(teamFallback ? { teamId: toPublicId('team', teamFallback.id) } : {})
        },
        createdAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        assigneeId: selected.userId,
        lastEventId: eventId,
        lastEventAt: now,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    if (policy) {
      await tx
        .update(assignmentPolicies)
        .set({ lastAssignedUserId: selected.userId, updatedAt: now })
        .where(eq(assignmentPolicies.id, policy.id))
    } else if (teamFallback) {
      await tx
        .update(teams)
        .set({ lastAssignedUserId: selected.userId, updatedAt: now })
        .where(eq(teams.id, teamFallback.id))
    }

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return {
      assignedUserId: selected.userId,
      policyId: effectivePolicyId,
      policyName: policy?.name ?? teamFallback?.name ?? 'routing policy',
      eventRow,
      summary,
      subject: conv.subject
    }
  })

  if (!txResult) return { assignedUserId: null, policyId: null }

  if (txResult.eventRow && realtimeHub) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(txResult.eventRow)
    })
  }
  if (txResult.summary && realtimeHub) {
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  }
  if (txResult.assignedUserId) {
    await dispatchAgentNotification({
      dbClients,
      realtimeHub,
      env,
      logger,
      workspaceId,
      userId: txResult.assignedUserId,
      conversationId,
      timelineEventId: txResult.eventRow?.id ?? null,
      kind: 'assigned',
      title: `Assigned via ${txResult.policyName ?? 'routing policy'}`,
      bodyPreview: txResult.subject ?? 'New conversation assigned to you'
    })
  }

  return { assignedUserId: txResult.assignedUserId, policyId: txResult.policyId }
}

export async function listWorkspaceLabels({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(workspaceLabels)
      .where(eq(workspaceLabels.workspaceId, workspaceId))
      .orderBy(asc(workspaceLabels.title))
  )
  return { ok: true as const, labels: rows.map(mapLabelRow) }
}

export async function upsertWorkspaceLabel({
  dbClients,
  workspaceId,
  userId,
  labelId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  labelId?: string
  input: UpsertWorkspaceLabelInput
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const slug = input.slug?.trim() || toSlug(input.title)
  if (!slug) return { ok: false as const, statusCode: 422 as const, error: 'Invalid label slug' }

  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const values = {
      title: input.title,
      slug,
      description: input.description ?? null,
      colorHex: input.colorHex,
      showInSidebar: input.showInSidebar,
      updatedAt: now
    }
    if (labelId) {
      const [updated] = await tx
        .update(workspaceLabels)
        .set(values)
        .where(and(eq(workspaceLabels.workspaceId, workspaceId), eq(workspaceLabels.id, labelId)))
        .returning()
      return updated
    }
    const [created] = await tx
      .insert(workspaceLabels)
      .values({ id: generateUuidV7(), workspaceId, ...values, createdAt: now })
      .returning()
    return created
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Label not found' }
  return { ok: true as const, label: mapLabelRow(row) }
}

export async function deleteWorkspaceLabel({
  dbClients,
  workspaceId,
  userId,
  labelId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  labelId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(workspaceLabels)
      .where(and(eq(workspaceLabels.workspaceId, workspaceId), eq(workspaceLabels.id, labelId)))
      .returning({ id: workspaceLabels.id })
  )
  if (!rows.length)
    return { ok: false as const, statusCode: 404 as const, error: 'Label not found' }
  return { ok: true as const }
}

export async function listSavedViews({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(savedViews)
      .where(
        and(
          eq(savedViews.workspaceId, workspaceId),
          or(eq(savedViews.visibility, 'workspace'), eq(savedViews.ownerUserId, userId))
        )
      )
      .orderBy(asc(savedViews.name))
  )
  return { ok: true as const, views: rows.map(mapSavedViewRow) }
}

export async function upsertSavedView({
  dbClients,
  workspaceId,
  userId,
  viewId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  viewId?: string
  input: UpsertSavedViewInput
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: input.visibility === 'workspace' ? 'admin' : 'agent'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const now = new Date()
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (viewId) {
      const [existing] = await tx
        .select()
        .from(savedViews)
        .where(and(eq(savedViews.workspaceId, workspaceId), eq(savedViews.id, viewId)))
        .limit(1)
      if (!existing) return { kind: 'not_found' as const }
      if (existing.visibility === 'personal' && existing.ownerUserId !== userId) {
        return { kind: 'forbidden' as const }
      }
      const [updated] = await tx
        .update(savedViews)
        .set({
          name: input.name,
          visibility: input.visibility,
          filtersJson: input.filters,
          sortBy: input.sortBy,
          sortDir: input.sortDir,
          updatedAt: now
        })
        .where(eq(savedViews.id, viewId))
        .returning()
      return updated ? { kind: 'ok' as const, row: updated } : { kind: 'not_found' as const }
    }

    const [created] = await tx
      .insert(savedViews)
      .values({
        id: generateUuidV7(),
        workspaceId,
        ownerUserId: userId,
        visibility: input.visibility,
        name: input.name,
        filtersJson: input.filters,
        sortBy: input.sortBy,
        sortDir: input.sortDir,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created ? { kind: 'ok' as const, row: created } : { kind: 'not_found' as const }
  })

  if (row.kind === 'forbidden')
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  if (row.kind === 'not_found') {
    return { ok: false as const, statusCode: 404 as const, error: 'Saved view not found' }
  }
  return { ok: true as const, view: mapSavedViewRow(row.row) }
}

export async function deleteSavedView({
  dbClients,
  workspaceId,
  userId,
  viewId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  viewId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(savedViews)
      .where(and(eq(savedViews.workspaceId, workspaceId), eq(savedViews.id, viewId)))
      .limit(1)
    if (!existing) return { kind: 'not_found' as const }
    if (existing.ownerUserId !== userId && access.role !== 'admin' && access.role !== 'owner') {
      return { kind: 'forbidden' as const }
    }
    await tx.delete(savedViews).where(eq(savedViews.id, viewId))
    return { kind: 'ok' as const }
  })

  if (deleted.kind === 'forbidden') {
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  }
  if (deleted.kind === 'not_found') {
    return { ok: false as const, statusCode: 404 as const, error: 'Saved view not found' }
  }
  return { ok: true as const }
}

export async function wakeExpiredSnoozedConversations({
  dbClients,
  realtimeHub,
  env,
  logger,
  workspaceId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  env?: AppEnv | undefined
  logger?: AppLogger | undefined
  workspaceId: string
}): Promise<{ woken: number }> {
  const now = new Date()
  const wokenItems = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const expired = await tx
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.status, 'snoozed'),
          lte(conversations.snoozedUntil, now)
        )
      )
      .limit(200)

    const results: Array<{
      conversationId: string
      assigneeId: string | null
      subject: string | null
      eventRow: typeof timelineEvents.$inferSelect | undefined
      summary: Awaited<ReturnType<typeof loadConversationSummary>>
    }> = []

    for (const conv of expired) {
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const eventId = generateUuidV7()
      const [eventRow] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId: conv.id,
          seqNum,
          actorType: 'system',
          actorId: null,
          actorName: 'Subiza Automation',
          eventType: 'status_change',
          visibility: 'internal',
          bodyMarkdown: 'Snooze timer expired; conversation reopened.',
          channelMetaJson: { from: 'snoozed', to: 'open', reason: 'timer_expired' },
          createdAt: now
        })
        .returning()

      await tx
        .update(conversations)
        .set({
          status: 'open',
          snoozedUntil: null,
          snoozeWakeReason: 'timer_expired',
          lastEventId: eventId,
          lastEventAt: now,
          updatedAt: now
        })
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conv.id)))

      const summary = await loadConversationSummary({ tx, workspaceId, conversationId: conv.id })
      results.push({
        conversationId: conv.id,
        assigneeId: conv.assigneeId,
        subject: conv.subject,
        eventRow,
        summary
      })
    }
    return results
  })

  for (const item of wokenItems) {
    if (item.eventRow && realtimeHub) {
      await realtimeHub.publishTimelineEvent({
        workspaceId,
        event: mapTimelineEventRow(item.eventRow)
      })
    }
    if (item.summary && realtimeHub) {
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: item.summary })
    }
    if (item.assigneeId) {
      await dispatchAgentNotification({
        dbClients,
        realtimeHub,
        env,
        logger,
        workspaceId,
        userId: item.assigneeId,
        conversationId: item.conversationId,
        timelineEventId: item.eventRow?.id ?? null,
        kind: 'new_message',
        title: 'Snoozed conversation reopened',
        bodyPreview: item.subject ?? 'A snoozed conversation is ready for follow-up'
      })
    }
  }

  return { woken: wokenItems.length }
}

export async function autoResolveIdleConversations({
  dbClients,
  realtimeHub,
  workspaceId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
}): Promise<{ resolved: number }> {
  const now = new Date()
  const resolvedItems = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .select({ autoResolveMinutes: workspaces.autoResolveMinutes })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)

    const minutes = ws?.autoResolveMinutes
    if (!minutes || minutes <= 0) return []

    const cutoff = new Date(now.getTime() - minutes * 60_000)
    const idleConvs = await tx
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.status, 'open'),
          sql`${conversations.lastAgentMessageAt} IS NOT NULL`,
          lte(conversations.lastAgentMessageAt, cutoff),
          sql`(${conversations.lastCustomerMessageAt} IS NULL OR ${conversations.lastAgentMessageAt} >= ${conversations.lastCustomerMessageAt})`
        )
      )
      .limit(200)

    const results: Array<{
      eventRow: typeof timelineEvents.$inferSelect | undefined
      summary: Awaited<ReturnType<typeof loadConversationSummary>>
    }> = []

    for (const conv of idleConvs) {
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const eventId = generateUuidV7()
      const [eventRow] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId: conv.id,
          seqNum,
          actorType: 'system',
          actorId: null,
          actorName: 'Subiza Automation',
          eventType: 'status_change',
          visibility: 'internal',
          bodyMarkdown: `Auto-resolved after ${minutes} minutes of inactivity.`,
          channelMetaJson: { from: 'open', to: 'resolved', reason: 'auto_resolve' },
          createdAt: now
        })
        .returning()

      await tx
        .update(conversations)
        .set({
          status: 'resolved',
          resolvedAt: now,
          lastEventId: eventId,
          lastEventAt: now,
          updatedAt: now
        })
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conv.id)))

      const summary = await loadConversationSummary({ tx, workspaceId, conversationId: conv.id })
      results.push({ eventRow, summary })
    }
    return results
  })

  for (const item of resolvedItems) {
    if (item.eventRow && realtimeHub) {
      await realtimeHub.publishTimelineEvent({
        workspaceId,
        event: mapTimelineEventRow(item.eventRow)
      })
    }
    if (item.summary && realtimeHub) {
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: item.summary })
    }
  }

  return { resolved: resolvedItems.length }
}

export async function maybeEmitOutOfOfficeReply({
  dbClients,
  realtimeHub,
  workspaceId,
  conversationId
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
}): Promise<boolean> {
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .select({
        businessHoursJson: workspaces.businessHoursJson,
        oooEnabled: workspaces.oooEnabled,
        oooMessageMarkdown: workspaces.oooMessageMarkdown
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)

    if (!ws?.oooEnabled || !ws.oooMessageMarkdown?.trim() || !ws.businessHoursJson) {
      return null
    }

    const now = new Date()
    if (isWithinBusinessHours(now, ws.businessHoursJson)) {
      return null
    }

    const [autonomousAgent] = await tx
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.autonomyMode, 'autonomous')))
      .limit(1)
    if (autonomousAgent) return null

    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const bodyMarkdown = ws.oooMessageMarkdown.trim()
    const [eventRow] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'system',
        actorId: null,
        actorName: 'Auto-Responder',
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown,
        channelMetaJson: { outOfOffice: true },
        createdAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        lastEventPreview: bodyMarkdown.replace(/\s+/g, ' ').slice(0, 140),
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { eventRow, summary }
  })

  if (!result) return false
  if (result.eventRow && realtimeHub) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(result.eventRow)
    })
  }
  if (result.summary && realtimeHub) {
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: result.summary })
  }
  return true
}
