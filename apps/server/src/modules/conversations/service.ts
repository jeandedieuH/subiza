import type { KeyRingConfig } from '@subiza/auth'
import {
  and,
  asc,
  attachments,
  contactIdentities,
  contacts,
  conversationReadStates,
  conversations,
  type DbClients,
  type DbTransaction,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  timelineEvents,
  users,
  withWorkspace,
  workspaceMembers,
  workspaceSequences
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AttachmentDto,
  type ContactIdentityProvider,
  type ConversationChannel,
  type ConversationPriority,
  type ConversationStatus,
  type ConversationSummaryDto,
  generateUuidV7,
  type InboxViewCountsDto,
  type ListConversationsQuery,
  safeParsePublicId,
  type TimelineActorType,
  type TimelineEventDto,
  type TimelineEventType,
  type TimelineVisibility,
  toPublicId
} from '@subiza/shared'
import { computeConversationSlaStatus } from '@subiza/workflows'
import { reserveConversationQuota, resolveWorkspaceEntitlement } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { aiJobNames } from '../ai/jobs'
import { assignConversationByPolicy } from '../automation/inbox-operations-service'
import { recalculateSlaForConversation } from '../automation/sla-service'
import { dispatchOutboundEmailReply } from '../channels/service'
import { buildCsatLink } from '../engagement'
import { dispatchAgentNotification } from '../notifications/service'
import {
  buildConversationVisibilityFilter,
  canViewConversation,
  resolveMemberPermissions
} from '../workspaces/permissions'
import type {
  ConversationDetailDto,
  ConversationListDto,
  CreateMessageBody,
  CreateMessageResponseDto,
  UpdateConversationBody,
  UpdateConversationResponseDto
} from './model'
import { allocateWorkspaceSeq } from './sequence'

function normalizeFlexibleUuid(
  entity: 'user' | 'team' | 'attachment' | 'event',
  value: string
): string | null {
  const trimmed = value.trim()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  return safeParsePublicId(entity, trimmed)
}

function buildPreview(bodyMarkdown: string): string {
  return bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 140)
}

export function extractMentionedUserIds(markdown: string): string[] {
  const ids = new Set<string>()
  const regex = /@\[([a-z]+_[0-9a-f-]{36}|[0-9a-f-]{36})\]/gi
  let match = regex.exec(markdown)
  while (match) {
    const raw = match[1]
    if (raw) {
      const parsed = normalizeFlexibleUuid('user', raw)
      if (parsed) ids.add(parsed)
    }
    match = regex.exec(markdown)
  }
  return [...ids]
}

export function mapTimelineEventRow(row: typeof timelineEvents.$inferSelect): TimelineEventDto {
  return {
    id: toPublicId('event', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    conversationId: toPublicId('conversation', row.conversationId),
    seqNum: Number(row.seqNum),
    actorType: row.actorType as TimelineActorType,
    actorId: row.actorId
      ? row.actorType === 'contact'
        ? toPublicId('contact', row.actorId)
        : row.actorType === 'agent'
          ? toPublicId('user', row.actorId)
          : row.actorId
      : null,
    actorName: row.actorName,
    eventType: row.eventType as TimelineEventType,
    visibility: row.visibility as TimelineVisibility,
    bodyMarkdown: row.bodyMarkdown,
    bodyHtmlSanitized: row.bodyHtmlSanitized ?? null,
    attachments: row.attachmentsJson ?? [],
    channelMeta: row.channelMetaJson ?? {},
    replyToEventId: row.replyToEventId ? toPublicId('event', row.replyToEventId) : null,
    deliveryStatus: (row.deliveryStatus as TimelineEventDto['deliveryStatus']) ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
    readAt: row.readAt?.toISOString() ?? null,
    translations: row.translationsJson ?? {},
    transcriptText: row.transcriptText ?? null,
    ...(Object.keys(row.interactivePayloadJson ?? {}).length > 0
      ? { interactivePayload: row.interactivePayloadJson }
      : {}),
    createdAt: row.createdAt.toISOString()
  }
}

export async function loadConversationSummary({
  tx,
  workspaceId,
  conversationId
}: {
  tx: DbTransaction
  workspaceId: string
  conversationId: string
}): Promise<ConversationSummaryDto | null> {
  const [row] = await tx
    .select({
      conv: conversations,
      contactName: contacts.name,
      contactEmail: contacts.primaryEmail,
      assigneeName: users.name
    })
    .from(conversations)
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .leftJoin(users, eq(conversations.assigneeId, users.id))
    .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
    .limit(1)

  if (!row) return null

  return {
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
    slaPolicyId: row.conv.slaPolicyId ?? null,
    firstResponseDueAt: row.conv.firstResponseDueAt
      ? row.conv.firstResponseDueAt.toISOString()
      : null,
    firstRespondedAt: row.conv.firstRespondedAt ? row.conv.firstRespondedAt.toISOString() : null,
    resolutionDueAt: row.conv.resolutionDueAt ? row.conv.resolutionDueAt.toISOString() : null,
    resolvedAt: row.conv.resolvedAt ? row.conv.resolvedAt.toISOString() : null,
    slaStatus: computeConversationSlaStatus({
      status: row.conv.status,
      firstResponseDueAt: row.conv.firstResponseDueAt,
      firstRespondedAt: row.conv.firstRespondedAt,
      resolutionDueAt: row.conv.resolutionDueAt,
      resolvedAt: row.conv.resolvedAt,
      metadata: row.conv.metadataJson
    }),
    lastEventId: row.conv.lastEventId ? toPublicId('event', row.conv.lastEventId) : null,
    lastEventAt: row.conv.lastEventAt ? row.conv.lastEventAt.toISOString() : null,
    lastEventPreview: row.conv.lastEventPreview,
    aiHandoffReason: row.conv.aiHandoffReason ?? null,
    createdAt: row.conv.createdAt.toISOString(),
    updatedAt: row.conv.updatedAt.toISOString()
  }
}

export type ListConversationsResult =
  { ok: true; data: ConversationListDto } | { ok: false; statusCode: 403; error: string }

export async function listConversations({
  dbClients,
  workspaceId,
  userId,
  query
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  query: ListConversationsQuery
}): Promise<ListConversationsResult> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const visibilitySql = buildConversationVisibilityFilter(perms, {
    assigneeId: conversations.assigneeId,
    teamId: conversations.teamId,
    channel: conversations.channel
  })

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const conditions = [eq(conversations.workspaceId, workspaceId)]
    if (visibilitySql) conditions.push(visibilitySql)

    const mentionToken = `%@[${toPublicId('user', userId)}]%`
    const participatingSql = sql`(
      ${conversations.assigneeId} = ${userId}
      OR EXISTS (
        SELECT 1 FROM timeline_events te
        WHERE te.workspace_id = ${workspaceId}
          AND te.conversation_id = ${conversations.id}
          AND (te.actor_id = ${userId} OR te.body_markdown ILIKE ${mentionToken})
      )
    )`

    if (query.view === 'my_inbox') {
      conditions.push(eq(conversations.assigneeId, userId))
      conditions.push(inArray(conversations.status, ['open', 'pending_ai']))
    } else if (query.view === 'participating') {
      conditions.push(participatingSql)
      conditions.push(inArray(conversations.status, ['open', 'pending_ai']))
    } else if (query.view === 'unassigned') {
      conditions.push(isNull(conversations.assigneeId))
      conditions.push(inArray(conversations.status, ['open', 'pending_ai']))
    } else if (query.view === 'pending_ai') {
      conditions.push(eq(conversations.status, 'pending_ai'))
    } else if (query.view === 'snoozed') {
      conditions.push(eq(conversations.status, 'snoozed'))
    } else if (query.view === 'all_open') {
      conditions.push(inArray(conversations.status, ['open', 'pending_ai']))
    } else if (query.view === 'resolved') {
      conditions.push(eq(conversations.status, 'resolved'))
    }

    if (query.priority) {
      conditions.push(eq(conversations.priority, query.priority))
    }

    if (query.channel) {
      conditions.push(eq(conversations.channel, query.channel))
    }

    if (query.status) {
      conditions.push(eq(conversations.status, query.status))
    }

    if (query.label) {
      conditions.push(sql`${conversations.tagsText} @> ARRAY[${query.label}]::text[]`)
    }

    if (query.assigneeId) {
      const normalizedAssignee = normalizeFlexibleUuid('user', query.assigneeId)
      if (normalizedAssignee) conditions.push(eq(conversations.assigneeId, normalizedAssignee))
    }

    if (query.teamId) {
      const normalizedTeam = normalizeFlexibleUuid('team', query.teamId)
      if (normalizedTeam) conditions.push(eq(conversations.teamId, normalizedTeam))
    }

    const search = query.search?.trim()
    if (search) {
      const pattern = `%${search}%`
      const searchCond = or(
        ilike(conversations.subject, pattern),
        ilike(conversations.lastEventPreview, pattern),
        ilike(contacts.name, pattern),
        ilike(contacts.primaryEmail, pattern)
      )
      if (searchCond) conditions.push(searchCond)
    }

    const sortExpr =
      query.sortBy === 'created_at'
        ? conversations.createdAt
        : query.sortBy === 'priority'
          ? sql`CASE ${conversations.priority} WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'normal' THEN 2 ELSE 1 END`
          : sql`COALESCE(${conversations.lastEventAt}, ${conversations.createdAt})`
    const orderClause = query.sortDir === 'asc' ? asc(sortExpr) : desc(sortExpr)

    const rows = await tx
      .select({
        conv: conversations,
        contactName: contacts.name,
        contactEmail: contacts.primaryEmail,
        assigneeName: users.name,
        lastEventSeq: sql<number>`COALESCE((SELECT seq_num FROM timeline_events te WHERE te.id = ${conversations.lastEventId}), 0)::bigint`,
        lastReadSeq: sql<number>`COALESCE(${conversationReadStates.lastReadSeq}, 0)::bigint`
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .leftJoin(users, eq(conversations.assigneeId, users.id))
      .leftJoin(
        conversationReadStates,
        and(
          eq(conversationReadStates.workspaceId, workspaceId),
          eq(conversationReadStates.conversationId, conversations.id),
          eq(conversationReadStates.userId, userId)
        )
      )
      .where(and(...conditions))
      .orderBy(orderClause)
      .limit(query.limit)

    const [countRow] = await tx
      .select({
        my_inbox: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} <> 'resolved' AND ${conversations.status} <> 'snoozed' AND ${conversations.status} <> 'over_quota' AND ${conversations.assigneeId} = ${userId})::int`,
        participating: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} <> 'resolved' AND ${conversations.status} <> 'snoozed' AND ${conversations.status} <> 'over_quota' AND ${participatingSql})::int`,
        unassigned: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} <> 'resolved' AND ${conversations.status} <> 'snoozed' AND ${conversations.status} <> 'over_quota' AND ${conversations.assigneeId} IS NULL)::int`,
        pending_ai: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} = 'pending_ai')::int`,
        snoozed: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} = 'snoozed')::int`,
        all_open: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} <> 'resolved' AND ${conversations.status} <> 'snoozed' AND ${conversations.status} <> 'over_quota')::int`,
        resolved: sql<number>`COUNT(*) FILTER (WHERE ${conversations.status} = 'resolved')::int`
      })
      .from(conversations)
      .where(
        and(eq(conversations.workspaceId, workspaceId), ...(visibilitySql ? [visibilitySql] : []))
      )

    const counts: InboxViewCountsDto = {
      my_inbox: Number(countRow?.my_inbox ?? 0),
      participating: Number(countRow?.participating ?? 0),
      unassigned: Number(countRow?.unassigned ?? 0),
      pending_ai: Number(countRow?.pending_ai ?? 0),
      snoozed: Number(countRow?.snoozed ?? 0),
      all_open: Number(countRow?.all_open ?? 0),
      resolved: Number(countRow?.resolved ?? 0)
    }

    const [seqRow] = await tx
      .select({ lastSeq: workspaceSequences.lastSeq })
      .from(workspaceSequences)
      .where(eq(workspaceSequences.workspaceId, workspaceId))
      .limit(1)

    return {
      rows,
      counts,
      lastSeq: Number(seqRow?.lastSeq ?? 0)
    }
  })

  return {
    ok: true,
    data: {
      conversations: result.rows.map((row) => ({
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
        slaPolicyId: row.conv.slaPolicyId ?? null,
        firstResponseDueAt: row.conv.firstResponseDueAt
          ? row.conv.firstResponseDueAt.toISOString()
          : null,
        firstRespondedAt: row.conv.firstRespondedAt
          ? row.conv.firstRespondedAt.toISOString()
          : null,
        resolutionDueAt: row.conv.resolutionDueAt ? row.conv.resolutionDueAt.toISOString() : null,
        resolvedAt: row.conv.resolvedAt ? row.conv.resolvedAt.toISOString() : null,
        slaStatus: computeConversationSlaStatus({
          status: row.conv.status,
          firstResponseDueAt: row.conv.firstResponseDueAt,
          firstRespondedAt: row.conv.firstRespondedAt,
          resolutionDueAt: row.conv.resolutionDueAt,
          resolvedAt: row.conv.resolvedAt,
          metadata: row.conv.metadataJson
        }),
        lastEventId: row.conv.lastEventId ? toPublicId('event', row.conv.lastEventId) : null,
        lastEventAt: row.conv.lastEventAt ? row.conv.lastEventAt.toISOString() : null,
        lastEventPreview: row.conv.lastEventPreview,
        lastEventSeq: Number(row.lastEventSeq ?? 0),
        unread: Number(row.lastEventSeq ?? 0) > Number(row.lastReadSeq ?? 0),
        createdAt: row.conv.createdAt.toISOString(),
        updatedAt: row.conv.updatedAt.toISOString()
      })),
      counts: result.counts,
      lastSeq: result.lastSeq
    }
  }
}

export type GetConversationDetailResult =
  { ok: true; data: ConversationDetailDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function getConversationDetail({
  dbClients,
  workspaceId,
  userId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  conversationId: string
}): Promise<GetConversationDetailResult> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const detail = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    if (!summary) return null
    if (!canViewConversation(perms, summary)) return null

    const contactUuid = safeParsePublicId('contact', summary.contactId)
    if (!contactUuid) return null

    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactUuid)))
      .limit(1)
    if (!contact) return null

    const identities = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.contactId, contact.id)
        )
      )
      .orderBy(asc(contactIdentities.createdAt))

    const events = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId)
        )
      )
      .orderBy(asc(timelineEvents.seqNum))

    const [seqRow] = await tx
      .select({ lastSeq: workspaceSequences.lastSeq })
      .from(workspaceSequences)
      .where(eq(workspaceSequences.workspaceId, workspaceId))
      .limit(1)

    return {
      summary,
      contact,
      identities,
      events,
      lastSeq: Number(seqRow?.lastSeq ?? 0)
    }
  })

  if (!detail) return { ok: false, statusCode: 404, error: 'Conversation not found' }

  return {
    ok: true,
    data: {
      conversation: detail.summary,
      contact: {
        id: toPublicId('contact', detail.contact.id),
        workspaceId: toPublicId('workspace', detail.contact.workspaceId),
        companyId: detail.contact.companyId
          ? toPublicId('company', detail.contact.companyId)
          : null,
        companyName: null,
        name: detail.contact.name,
        primaryEmail: detail.contact.primaryEmail,
        phone: detail.contact.phone,
        locale: detail.contact.locale,
        timezone: detail.contact.timezone,
        avatarUrl: detail.contact.avatarUrl ?? null,
        location: detail.contact.location ?? null,
        socialProfiles: detail.contact.socialProfilesJson ?? {},
        blockedAt: detail.contact.blockedAt ? detail.contact.blockedAt.toISOString() : null,
        blockedReason: detail.contact.blockedReason ?? null,
        attributes: detail.contact.attributesJson,
        firstSeenAt: detail.contact.firstSeenAt.toISOString(),
        lastSeenAt: detail.contact.lastSeenAt.toISOString(),
        identities: detail.identities.map((i) => ({
          id: i.id,
          provider: i.provider as ContactIdentityProvider,
          identifier: i.identifier,
          verifiedAt: i.verifiedAt ? i.verifiedAt.toISOString() : null,
          createdAt: i.createdAt.toISOString()
        }))
      },
      events: detail.events.map(mapTimelineEventRow),
      lastSeq: detail.lastSeq
    }
  }
}

export async function resolveAndLinkAttachments({
  tx,
  workspaceId,
  conversationId,
  timelineEventId,
  attachmentIds,
  urlPrefix,
  uploader
}: {
  tx: DbTransaction
  workspaceId: string
  conversationId: string
  timelineEventId: string
  attachmentIds?: string[] | undefined
  urlPrefix: string
  uploader?: { type: 'agent' | 'contact'; id: string } | undefined
}): Promise<AttachmentDto[]> {
  if (!attachmentIds || attachmentIds.length === 0) return []

  const uuids = attachmentIds
    .map((id) => normalizeFlexibleUuid('attachment', id))
    .filter((id): id is string => Boolean(id))
  if (uuids.length === 0) return []

  const filters = [
    eq(attachments.workspaceId, workspaceId),
    inArray(attachments.id, uuids),
    isNull(attachments.conversationId)
  ]
  if (uploader) {
    filters.push(eq(attachments.uploadedByType, uploader.type))
    filters.push(eq(attachments.uploadedById, uploader.id))
  }

  const rows = await tx
    .select()
    .from(attachments)
    .where(and(...filters))

  if (rows.length === 0) return []

  await tx
    .update(attachments)
    .set({
      conversationId,
      timelineEventId
    })
    .where(
      and(
        eq(attachments.workspaceId, workspaceId),
        isNull(attachments.conversationId),
        inArray(
          attachments.id,
          rows.map((r) => r.id)
        )
      )
    )

  return rows.map((row) => {
    const publicId = toPublicId('attachment', row.id)
    return {
      id: publicId,
      filename: row.filename,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      url: `${urlPrefix}/${publicId}`
    }
  })
}

export type CreateAgentMessageResult =
  | { ok: true; data: CreateMessageResponseDto }
  | { ok: false; statusCode: 403 | 404 | 422; error: string }

export async function createAgentTimelineEvent({
  dbClients,
  realtimeHub,
  jobQueue,
  env,
  logger,
  keyConfig,
  storageDriver,
  workspaceId,
  conversationId,
  userId,
  userName,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  jobQueue?: JobQueue | null | undefined
  env: AppEnv
  logger?: AppLogger | undefined
  keyConfig?: KeyRingConfig
  storageDriver?: StorageDriver
  workspaceId: string
  conversationId: string
  userId: string
  userName: string
  input: CreateMessageBody
}): Promise<CreateAgentMessageResult> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Agent role required to reply' }

  const wsPublicId = toPublicId('workspace', workspaceId)

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (conv && !canViewConversation(perms, conv)) return null

    if (!conv) return null

    const [contact] = await tx
      .select({ name: contacts.name, primaryEmail: contacts.primaryEmail })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, conv.contactId)))
      .limit(1)

    const now = new Date()
    const eventId = generateUuidV7()
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const isInternal = input.visibility === 'internal'
    const eventType: TimelineEventType = isInternal ? 'internal_note' : 'message'

    // The timeline event must exist before attachments reference it (FK on timeline_event_id),
    // so insert it first with empty attachments and fill attachmentsJson after linking.
    const resolvedSubject = input.emailSubject?.trim() || conv.subject || 'Support Reply'
    const channelMeta: Record<string, unknown> = {
      contactId: toPublicId('contact', conv.contactId)
    }
    if (conv.channel === 'email' && !isInternal) {
      channelMeta.channel = 'email'
      channelMeta.subject = resolvedSubject
      if (input.emailCc && input.emailCc.length > 0) channelMeta.cc = input.emailCc
      if (input.emailBcc && input.emailBcc.length > 0) channelMeta.bcc = input.emailBcc
    }

    const requestedReplyToEventId = input.replyToEventId
      ? normalizeFlexibleUuid('event', input.replyToEventId)
      : null
    const [replyTarget] = requestedReplyToEventId
      ? await tx
          .select({ id: timelineEvents.id })
          .from(timelineEvents)
          .where(
            and(
              eq(timelineEvents.workspaceId, workspaceId),
              eq(timelineEvents.conversationId, conversationId),
              eq(timelineEvents.id, requestedReplyToEventId)
            )
          )
          .limit(1)
      : [null]

    const [insertedBase] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'agent',
        actorId: userId,
        actorName: userName,
        eventType,
        visibility: input.visibility,
        bodyMarkdown: input.bodyMarkdown,
        attachmentsJson: [],
        channelMetaJson: channelMeta,
        replyToEventId: replyTarget?.id ?? null,
        deliveryStatus: input.visibility === 'public' ? 'sent' : null,
        createdAt: now
      })
      .returning()

    const linkedAttachments = await resolveAndLinkAttachments({
      tx,
      workspaceId,
      conversationId,
      timelineEventId: eventId,
      attachmentIds: input.attachmentIds,
      urlPrefix: `/api/v1/workspaces/${wsPublicId}/attachments`,
      uploader: { type: 'agent', id: userId }
    })

    const [inserted] =
      linkedAttachments.length > 0
        ? await tx
            .update(timelineEvents)
            .set({ attachmentsJson: linkedAttachments })
            .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventId)))
            .returning()
        : [insertedBase]

    const attachmentStorageRows =
      linkedAttachments.length > 0
        ? await tx
            .select({
              storageKey: attachments.storageKey,
              filename: attachments.filename,
              mimeType: attachments.mimeType
            })
            .from(attachments)
            .where(
              and(
                eq(attachments.workspaceId, workspaceId),
                eq(attachments.timelineEventId, eventId)
              )
            )
        : []

    const nextStatus = input.resolveAfterSend ? 'resolved' : conv.status
    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        lastEventPreview: isInternal ? conv.lastEventPreview : buildPreview(input.bodyMarkdown),
        ...(!isInternal ? { lastAgentMessageAt: now } : {}),
        firstRespondedAt: !isInternal && !conv.firstRespondedAt ? now : conv.firstRespondedAt,
        subject: input.emailSubject?.trim() ? input.emailSubject.trim() : conv.subject,
        status: nextStatus,
        resolvedAt: input.resolveAfterSend ? now : conv.resolvedAt,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    await tx
      .insert(conversationReadStates)
      .values({
        workspaceId,
        conversationId,
        userId,
        lastReadSeq: seqNum,
        updatedAt: now
      })
      .onConflictDoUpdate({
        target: [
          conversationReadStates.workspaceId,
          conversationReadStates.conversationId,
          conversationReadStates.userId
        ],
        set: {
          lastReadSeq: sql`GREATEST(${conversationReadStates.lastReadSeq}, ${seqNum})`,
          updatedAt: now
        }
      })

    const mentionedIds = extractMentionedUserIds(input.bodyMarkdown).filter((id) => id !== userId)
    const validMentionedIds =
      mentionedIds.length > 0
        ? (
            await tx
              .select({ userId: workspaceMembers.userId })
              .from(workspaceMembers)
              .where(
                and(
                  eq(workspaceMembers.workspaceId, workspaceId),
                  inArray(workspaceMembers.userId, mentionedIds)
                )
              )
          ).map((row) => row.userId)
        : []

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return inserted && summary
      ? {
          event: inserted,
          summary,
          convChannel: conv.channel,
          contactId: conv.contactId,
          resolvedSubject,
          contactEmail: contact?.primaryEmail ?? null,
          contactName: contact?.name ?? null,
          attachmentStorageRows,
          validMentionedIds
        }
      : null
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Conversation not found' }
  if ('kind' in txResult && txResult.kind === 'invalid_assignee') {
    return { ok: false, statusCode: 422, error: 'Assignee must be a member of this workspace' }
  }

  let finalEvent = txResult.event
  if (
    txResult.convChannel === 'email' &&
    input.visibility === 'public' &&
    keyConfig &&
    storageDriver
  ) {
    let deliveryMeta: Record<string, unknown>
    try {
      const delivery = await dispatchOutboundEmailReply({
        dbClients,
        keyConfig,
        storageDriver,
        env,
        workspaceId,
        conversationId,
        contactEmail: txResult.contactEmail,
        contactName: txResult.contactName,
        agentName: userName,
        subject: txResult.resolvedSubject,
        bodyMarkdown: input.resolveAfterSend
          ? `${input.bodyMarkdown}

---
How was your support experience? [Rate this conversation](${buildCsatLink({ appUrl: env.APP_URL, secret: env.BETTER_AUTH_SECRET, workspaceId, conversationId, contactId: txResult.contactId })})`
          : input.bodyMarkdown,
        cc: input.emailCc,
        bcc: input.emailBcc,
        attachmentRows: txResult.attachmentStorageRows
      })
      deliveryMeta = delivery.sent
        ? {
            status: 'sent',
            messageId: delivery.messageId,
            ...(delivery.providerMessageId ? { providerMessageId: delivery.providerMessageId } : {})
          }
        : { status: 'skipped', error: delivery.error }
    } catch (err) {
      deliveryMeta = {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Outbound email dispatch failed'
      }
    }

    const updatedMeta = {
      ...(finalEvent.channelMetaJson ?? {}),
      emailDelivery: deliveryMeta
    }
    const nextDeliveryStatus = deliveryMeta.status === 'sent' ? 'sent' : 'failed'
    const [updatedEvent] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      return tx
        .update(timelineEvents)
        .set({ channelMetaJson: updatedMeta, deliveryStatus: nextDeliveryStatus })
        .where(
          and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, finalEvent.id))
        )
        .returning()
    })
    if (updatedEvent) finalEvent = updatedEvent
  }

  const eventDto = mapTimelineEventRow(finalEvent)
  await realtimeHub.publishTimelineEvent({ workspaceId, event: eventDto })
  await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })

  if (jobQueue && txResult.attachmentStorageRows.some((att) => att.mimeType.startsWith('audio/'))) {
    await jobQueue
      .send(
        aiJobNames.transcribeAttachment,
        { workspaceId, timelineEventId: finalEvent.id },
        { singletonKey: `transcribe:${finalEvent.id}` }
      )
      .catch(() => undefined)
  }

  for (const mentionedUserId of txResult.validMentionedIds) {
    await dispatchAgentNotification({
      dbClients,
      realtimeHub,
      env,
      logger,
      workspaceId,
      userId: mentionedUserId,
      conversationId,
      timelineEventId: finalEvent.id,
      kind: 'mention',
      title: `${userName} mentioned you`,
      bodyPreview: buildPreview(input.bodyMarkdown)
    })
  }

  return {
    ok: true,
    data: {
      event: eventDto,
      conversation: txResult.summary
    }
  }
}

export type UpdateConversationResult =
  | { ok: true; data: UpdateConversationResponseDto }
  | { ok: false; statusCode: 403 | 404 | 422; error: string }

export async function updateConversation({
  dbClients,
  realtimeHub,
  jobQueue,
  env,
  logger,
  workspaceId,
  conversationId,
  userId,
  userName,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  jobQueue?: JobQueue | null | undefined
  env?: AppEnv | undefined
  logger?: AppLogger | undefined
  workspaceId: string
  conversationId: string
  userId: string
  userName: string
  input: UpdateConversationBody
}): Promise<UpdateConversationResult> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!perms) return { ok: false, statusCode: 403, error: 'Agent role required' }

  let resolvedAssigneeId: string | null | undefined
  if (input.assigneeId !== undefined) {
    if (input.assigneeId === null) {
      resolvedAssigneeId = null
    } else {
      const parsed = normalizeFlexibleUuid('user', input.assigneeId)
      if (!parsed) return { ok: false, statusCode: 422, error: 'Invalid assigneeId' }
      resolvedAssigneeId = parsed
    }
  }

  let resolvedTeamId: string | null | undefined
  if (input.teamId !== undefined) {
    if (input.teamId === null) {
      resolvedTeamId = null
    } else {
      const parsed = normalizeFlexibleUuid('team', input.teamId)
      if (!parsed) return { ok: false, statusCode: 422, error: 'Invalid teamId' }
      resolvedTeamId = parsed
    }
  }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)

    if (!existing || !canViewConversation(perms, existing)) return null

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
      if (!member) {
        return { kind: 'invalid_assignee' as const }
      }
    }

    const now = new Date()
    const createdEvents: Array<typeof timelineEvents.$inferSelect> = []
    let latestEventId = existing.lastEventId
    let latestEventAt = existing.lastEventAt

    if (input.status !== undefined && input.status !== existing.status) {
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const eventId = generateUuidV7()
      const [statusEvt] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId,
          seqNum,
          actorType: 'agent',
          actorId: userId,
          actorName: userName,
          eventType: 'status_change',
          visibility: 'internal',
          bodyMarkdown: `Changed status from ${existing.status} to ${input.status}.`,
          channelMetaJson: { from: existing.status, to: input.status },
          createdAt: now
        })
        .returning()
      if (statusEvt) {
        createdEvents.push(statusEvt)
        latestEventId = eventId
        latestEventAt = now
      }
    }

    if (resolvedAssigneeId !== undefined && resolvedAssigneeId !== existing.assigneeId) {
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const eventId = generateUuidV7()
      let assigneeLabel = 'Unassigned'
      if (resolvedAssigneeId) {
        const [targetUser] = await tx
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, resolvedAssigneeId))
          .limit(1)
        assigneeLabel = targetUser?.name ?? toPublicId('user', resolvedAssigneeId)
      }

      const [assignEvt] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId,
          seqNum,
          actorType: 'agent',
          actorId: userId,
          actorName: userName,
          eventType: 'assignment',
          visibility: 'internal',
          bodyMarkdown: resolvedAssigneeId
            ? `Assigned conversation to ${assigneeLabel}.`
            : 'Unassigned conversation.',
          channelMetaJson: {
            assigneeId: resolvedAssigneeId ? toPublicId('user', resolvedAssigneeId) : null
          },
          createdAt: now
        })
        .returning()
      if (assignEvt) {
        createdEvents.push(assignEvt)
        latestEventId = eventId
        latestEventAt = now
      }
    }

    const nextStatus = input.status ?? existing.status
    if (
      existing.status === 'over_quota' &&
      nextStatus !== 'over_quota' &&
      nextStatus !== 'resolved' &&
      env
    ) {
      const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
      const quota = await reserveConversationQuota({ tx, entitlement, workspaceId })
      if (!quota.allowed) {
        return { kind: 'quota_blocked' as const }
      }
    }
    const nextResolvedAt =
      input.status === 'resolved' ? now : input.status !== undefined ? null : existing.resolvedAt
    const isReopened =
      existing.status === 'resolved' && (nextStatus === 'open' || nextStatus === 'pending_ai')

    await tx
      .update(conversations)
      .set({
        status: nextStatus,
        priority: input.priority ?? existing.priority,
        assigneeId: resolvedAssigneeId !== undefined ? resolvedAssigneeId : existing.assigneeId,
        teamId: resolvedTeamId !== undefined ? resolvedTeamId : existing.teamId,
        subject: input.subject !== undefined ? input.subject : existing.subject,
        tagsText: input.tags !== undefined ? input.tags : existing.tagsText,
        snoozedUntil:
          input.snoozedUntil !== undefined
            ? input.snoozedUntil
              ? new Date(input.snoozedUntil)
              : null
            : existing.snoozedUntil,
        resolvedAt: nextResolvedAt,
        ...(isReopened ? { reopenedCount: sql`${conversations.reopenedCount} + 1` } : {}),
        lastEventId: latestEventId,
        lastEventAt: latestEventAt,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return summary
      ? {
          summary,
          createdEvents,
          previousStatus: existing.status,
          nextStatus,
          priorityChanged: input.priority !== undefined && input.priority !== existing.priority,
          previousAssigneeId: existing.assigneeId,
          nextAssigneeId:
            resolvedAssigneeId !== undefined ? resolvedAssigneeId : existing.assigneeId,
          teamAssigned:
            resolvedTeamId !== undefined && resolvedTeamId !== existing.teamId
              ? resolvedTeamId
              : null
        }
      : null
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Conversation not found' }
  if ('kind' in txResult && txResult.kind === 'invalid_assignee') {
    return { ok: false, statusCode: 422, error: 'Assignee must be a member of this workspace' }
  }
  if ('kind' in txResult && txResult.kind === 'quota_blocked') {
    return {
      ok: false,
      statusCode: 403,
      error: 'Monthly conversation limit reached. Upgrade your plan to reopen this conversation.'
    }
  }

  let finalSummary = txResult.summary
  if (txResult.priorityChanged) {
    await recalculateSlaForConversation({ dbClients, workspaceId, conversationId })
    const refreshed = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      loadConversationSummary({ tx, workspaceId, conversationId })
    )
    if (refreshed) finalSummary = refreshed
  }

  const mappedEvents = txResult.createdEvents.map(mapTimelineEventRow)
  for (const event of mappedEvents) {
    await realtimeHub.publishTimelineEvent({ workspaceId, event })
  }
  await realtimeHub.publishConversationUpdated({ workspaceId, conversation: finalSummary })

  if (jobQueue && txResult.nextStatus === 'resolved' && txResult.previousStatus !== 'resolved') {
    await Promise.all([
      jobQueue
        .send(
          aiJobNames.extractMemories,
          { workspaceId, conversationId },
          { singletonKey: `memories:${conversationId}` }
        )
        .catch(() => undefined),
      jobQueue
        .send(
          aiJobNames.mineFaqGaps,
          { workspaceId, conversationId },
          { singletonKey: `faq-gap:${conversationId}` }
        )
        .catch(() => undefined)
    ])
  }

  if (
    txResult.nextAssigneeId &&
    txResult.nextAssigneeId !== txResult.previousAssigneeId &&
    txResult.nextAssigneeId !== userId
  ) {
    await dispatchAgentNotification({
      dbClients,
      realtimeHub,
      env,
      logger,
      workspaceId,
      userId: txResult.nextAssigneeId,
      conversationId,
      timelineEventId: txResult.createdEvents.at(-1)?.id ?? null,
      kind: 'assigned',
      title: `${userName} assigned a conversation to you`,
      bodyPreview:
        txResult.summary.subject ?? txResult.summary.lastEventPreview ?? 'Open conversation'
    })
  } else if (
    txResult.teamAssigned &&
    !txResult.nextAssigneeId &&
    resolvedAssigneeId === undefined
  ) {
    await assignConversationByPolicy({
      dbClients,
      realtimeHub,
      env,
      logger,
      workspaceId,
      conversationId,
      targetType: 'team',
      targetId: txResult.teamAssigned
    })
  }

  return {
    ok: true,
    data: {
      conversation: finalSummary,
      events: mappedEvents
    }
  }
}

export async function getEventsSinceSeq({
  dbClients,
  workspaceId,
  lastSeq,
  contactId,
  visibilityFilter
}: {
  dbClients: DbClients
  workspaceId: string
  lastSeq: number
  contactId?: string | undefined
  visibilityFilter?: ReturnType<typeof buildConversationVisibilityFilter> | undefined
}): Promise<{ syncRequired: boolean; events: TimelineEventDto[]; lastSeq: number }> {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const conditions = [
      eq(timelineEvents.workspaceId, workspaceId),
      gt(timelineEvents.seqNum, lastSeq)
    ]

    if (contactId) {
      const contactConvs = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, contactId))
        )

      const convIds = contactConvs.map((c) => c.id)
      if (convIds.length === 0) {
        return { syncRequired: false, events: [], lastSeq }
      }
      conditions.push(eq(timelineEvents.visibility, 'public'))
      conditions.push(inArray(timelineEvents.conversationId, convIds))
    } else if (visibilityFilter) {
      const allowedConvs = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.workspaceId, workspaceId), visibilityFilter))
      const convIds = allowedConvs.map((c) => c.id)
      if (convIds.length === 0) {
        return { syncRequired: false, events: [], lastSeq }
      }
      conditions.push(inArray(timelineEvents.conversationId, convIds))
    }

    const rows = await tx
      .select()
      .from(timelineEvents)
      .where(and(...conditions))
      .orderBy(asc(timelineEvents.seqNum))
      .limit(501)

    if (rows.length > 500) {
      return { syncRequired: true, events: [], lastSeq }
    }

    const mapped = rows.map((row) => {
      const dto = mapTimelineEventRow(row)
      if (!contactId) return dto
      return {
        ...dto,
        attachments: dto.attachments.map((att) => ({
          ...att,
          url: `/api/v1/widget/attachments/${encodeURIComponent(att.id)}`
        }))
      }
    })
    const newestSeq = mapped[mapped.length - 1]?.seqNum ?? lastSeq
    return {
      syncRequired: false,
      events: mapped,
      lastSeq: newestSeq
    }
  })
}
