import {
  and,
  asc,
  contacts,
  conversations,
  type DbClients,
  eq,
  inArray,
  timelineEvents,
  users,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type BulkUpdateConversationsInput,
  type ConversationChannel,
  type ConversationPriority,
  type ConversationStatus,
  type ConversationSummaryDto,
  type SendTranscriptInput,
  safeParsePublicId,
  toPublicId
} from '@subiza/shared'
import { renderConversationTranscriptEmail } from '../../emails/render'
import { workspaceHasFeature } from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { sendSystemEmail } from '../../libs/system-email'
import { canViewConversation, resolveMemberPermissions } from '../workspaces/permissions'

function normalizeFlexibleId(
  entity: 'user' | 'team' | 'conversation',
  value: string
): string | null {
  const trimmed = value.trim()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  return safeParsePublicId(entity, trimmed)
}

export async function bulkUpdateConversations({
  dbClients,
  realtimeHub,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  userId: string
  input: BulkUpdateConversationsInput
}) {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false as const, statusCode: 403 as const, error: 'Agent role required' }

  const convUuids = Array.from(
    new Set(
      input.conversationIds
        .map((id) => normalizeFlexibleId('conversation', id))
        .filter((id): id is string => Boolean(id))
    )
  )
  if (convUuids.length === 0) {
    return { ok: false as const, statusCode: 422 as const, error: 'No valid conversationIds' }
  }

  let resolvedAssigneeId: string | null | undefined
  if (input.assigneeId !== undefined) {
    if (input.assigneeId === null) {
      resolvedAssigneeId = null
    } else {
      const parsed = normalizeFlexibleId('user', input.assigneeId)
      if (!parsed)
        return { ok: false as const, statusCode: 422 as const, error: 'Invalid assigneeId' }
      resolvedAssigneeId = parsed
    }
  }

  let resolvedTeamId: string | null | undefined
  if (input.teamId !== undefined) {
    if (input.teamId === null) {
      resolvedTeamId = null
    } else {
      const parsed = normalizeFlexibleId('team', input.teamId)
      if (!parsed) return { ok: false as const, statusCode: 422 as const, error: 'Invalid teamId' }
      resolvedTeamId = parsed
    }
  }

  const now = new Date()
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (resolvedAssigneeId) {
      const [member] = await tx
        .select({ userId: workspaceMembers.userId })
        .from(workspaceMembers)
        .where(
          and(
            eq(workspaceMembers.workspaceId, workspaceId),
            eq(workspaceMembers.userId, resolvedAssigneeId)
          )
        )
        .limit(1)
      if (!member) return { kind: 'invalid_assignee' as const }
    }

    const rawExistingRows = await tx
      .select({
        id: conversations.id,
        tagsText: conversations.tagsText,
        assigneeId: conversations.assigneeId,
        teamId: conversations.teamId,
        channel: conversations.channel
      })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), inArray(conversations.id, convUuids)))

    const existingRows = rawExistingRows.filter((row) => canViewConversation(perms, row))
    if (existingRows.length === 0) return { kind: 'ok' as const, summaries: [] }

    const targetIds = existingRows.map((r) => r.id)
    const hasLabelMutation =
      (input.addLabels && input.addLabels.length > 0) ||
      (input.removeLabels && input.removeLabels.length > 0)

    if (!hasLabelMutation) {
      await tx
        .update(conversations)
        .set({
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.status === 'resolved'
            ? { resolvedAt: now }
            : input.status !== undefined
              ? { resolvedAt: null }
              : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(resolvedAssigneeId !== undefined ? { assigneeId: resolvedAssigneeId } : {}),
          ...(resolvedTeamId !== undefined ? { teamId: resolvedTeamId } : {}),
          updatedAt: now
        })
        .where(
          and(eq(conversations.workspaceId, workspaceId), inArray(conversations.id, targetIds))
        )
    } else {
      const addSet = (input.addLabels ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
      const removeSet = new Set(
        (input.removeLabels ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
      )
      for (const row of existingRows) {
        const nextTags = new Set(row.tagsText)
        for (const tag of addSet) nextTags.add(tag)
        for (const tag of removeSet) nextTags.delete(tag)
        await tx
          .update(conversations)
          .set({
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.status === 'resolved'
              ? { resolvedAt: now }
              : input.status !== undefined
                ? { resolvedAt: null }
                : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            ...(resolvedAssigneeId !== undefined ? { assigneeId: resolvedAssigneeId } : {}),
            ...(resolvedTeamId !== undefined ? { teamId: resolvedTeamId } : {}),
            tagsText: [...nextTags].sort(),
            updatedAt: now
          })
          .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, row.id)))
      }
    }

    const summaryRows = await tx
      .select({
        conv: conversations,
        contactName: contacts.name,
        contactEmail: contacts.primaryEmail,
        assigneeName: users.name
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .leftJoin(users, eq(conversations.assigneeId, users.id))
      .where(and(eq(conversations.workspaceId, workspaceId), inArray(conversations.id, targetIds)))

    const summaries: ConversationSummaryDto[] = summaryRows.map((row) => ({
      id: toPublicId('conversation', row.conv.id),
      workspaceId: toPublicId('workspace', row.conv.workspaceId),
      contactId: toPublicId('contact', row.conv.contactId),
      contactName: row.contactName,
      contactEmail: row.contactEmail,
      channel: row.conv.channel as ConversationChannel,
      status: row.conv.status as ConversationStatus,
      priority: row.conv.priority as ConversationPriority,
      assigneeId: row.conv.assigneeId ? toPublicId('user', row.conv.assigneeId) : null,
      assigneeName: row.assigneeName ?? null,
      teamId: row.conv.teamId ? toPublicId('team', row.conv.teamId) : null,
      subject: row.conv.subject,
      tags: row.conv.tagsText ?? [],
      snoozedUntil: row.conv.snoozedUntil ? row.conv.snoozedUntil.toISOString() : null,
      lastEventId: row.conv.lastEventId ? toPublicId('event', row.conv.lastEventId) : null,
      lastEventAt: row.conv.lastEventAt ? row.conv.lastEventAt.toISOString() : null,
      lastEventPreview: row.conv.lastEventPreview,
      createdAt: row.conv.createdAt.toISOString(),
      updatedAt: row.conv.updatedAt.toISOString()
    }))

    return { kind: 'ok' as const, summaries }
  })

  if (result.kind === 'invalid_assignee') {
    return {
      ok: false as const,
      statusCode: 422 as const,
      error: 'Assignee must be a member of this workspace'
    }
  }

  if (realtimeHub) {
    await Promise.all(
      result.summaries.map((conversation) =>
        realtimeHub.publishConversationUpdated({ workspaceId, conversation })
      )
    )
  }

  return {
    ok: true as const,
    data: {
      updatedCount: result.summaries.length,
      conversations: result.summaries
    }
  }
}

export async function sendConversationTranscript({
  dbClients,
  env,
  logger,
  workspaceId,
  conversationId,
  userId,
  input
}: {
  dbClients: DbClients
  env: AppEnv
  logger?: AppLogger | undefined
  workspaceId: string
  conversationId: string
  userId: string
  input: SendTranscriptInput
}) {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false as const, statusCode: 403 as const, error: 'Agent role required' }

  const loaded = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [ws] = await tx
      .select({
        name: workspaces.name,
        logoUrl: workspaces.logoUrl,
        whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy,
        settingsJson: workspaces.settingsJson
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    const [conv] = await tx
      .select({
        id: conversations.id,
        subject: conversations.subject,
        assigneeId: conversations.assigneeId,
        teamId: conversations.teamId,
        channel: conversations.channel
      })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv || !ws) return null
    if (!canViewConversation(perms, conv)) return null

    const eventRows = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId),
          ...(input.includeInternalNotes ? [] : [eq(timelineEvents.visibility, 'public')])
        )
      )
      .orderBy(asc(timelineEvents.seqNum))

    return { ws, conv, eventRows }
  })

  if (!loaded)
    return { ok: false as const, statusCode: 404 as const, error: 'Conversation not found' }

  const allowWhiteLabel = await workspaceHasFeature({
    dbClients,
    workspaceId,
    env,
    feature: 'whiteLabel'
  })
  const hidePoweredBy = Boolean(loaded.ws.whiteLabelHidePoweredBy && allowWhiteLabel)
  const publicConvId = toPublicId('conversation', loaded.conv.id)
  const subject = loaded.conv.subject ?? `Conversation ${publicConvId}`
  const rendered = await renderConversationTranscriptEmail({
    workspaceName: loaded.ws.name,
    conversationSubject: subject,
    conversationId: publicConvId,
    brandColor: loaded.ws.settingsJson?.brandColor ?? null,
    logoUrl: loaded.ws.logoUrl,
    hidePoweredBy,
    entries: loaded.eventRows.map((evt) => ({
      actorName: evt.actorName ?? evt.actorType,
      actorType: evt.actorType,
      timestamp: evt.createdAt.toISOString(),
      bodyMarkdown: evt.bodyMarkdown
    }))
  })

  if (logger) {
    await sendSystemEmail({
      env,
      logger,
      to: input.recipientEmail,
      subject: `[${loaded.ws.name}] Transcript: ${subject}`,
      html: rendered.html,
      text: rendered.text,
      devLogContext: { conversationId: publicConvId, recipientEmail: input.recipientEmail }
    })
  }

  return { ok: true as const }
}
