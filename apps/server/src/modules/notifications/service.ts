import {
  agentNotificationPreferences,
  agentNotifications,
  agentPushSubscriptions,
  and,
  conversationReadStates,
  conversations,
  type DbClients,
  DEFAULT_SUBSCRIBED_NOTIFICATION_EVENTS,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  sql,
  timelineEvents,
  users,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AgentNotificationDto,
  type EmailDigestMode,
  generateUuidV7,
  type InboxUnreadCountsDto,
  type NotificationKind,
  type NotificationPreferencesDto,
  type PushSubscriptionDto,
  type PushSubscriptionKind,
  type RegisterPushSubscriptionInput,
  toPublicId,
  type UpdateNotificationPreferencesInput
} from '@subiza/shared'
import { renderAgentNotificationEmail } from '../../emails/render'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { sendSystemEmail } from '../../libs/system-email'
import { requireWorkspaceAccess } from '../workspaces/service'
import { sendWebPushNotification } from './web-push'

function mapNotificationRow(row: typeof agentNotifications.$inferSelect): AgentNotificationDto {
  return {
    id: toPublicId('notification', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    userId: toPublicId('user', row.userId),
    conversationId: row.conversationId ? toPublicId('conversation', row.conversationId) : null,
    timelineEventId: row.timelineEventId ? toPublicId('event', row.timelineEventId) : null,
    kind: row.kind as NotificationKind,
    title: row.title,
    bodyPreview: row.bodyPreview,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString()
  }
}

function mapPreferencesRow(
  row?: typeof agentNotificationPreferences.$inferSelect
): NotificationPreferencesDto {
  return {
    desktopEnabled: row?.desktopEnabled ?? true,
    soundEnabled: row?.soundEnabled ?? true,
    emailDigestMode: (row?.emailDigestMode as EmailDigestMode) ?? 'off',
    subscribedEvents: row?.subscribedEventsJson ?? DEFAULT_SUBSCRIBED_NOTIFICATION_EVENTS
  }
}

function mapPushSubscriptionRow(
  row: typeof agentPushSubscriptions.$inferSelect
): PushSubscriptionDto {
  return {
    id: row.id,
    workspaceId: toPublicId('workspace', row.workspaceId),
    userId: toPublicId('user', row.userId),
    kind: row.kind as PushSubscriptionKind,
    endpointOrToken: row.endpointOrToken,
    deviceName: row.deviceName ?? null,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    createdAt: row.createdAt.toISOString()
  }
}

export async function dispatchAgentNotification({
  dbClients,
  realtimeHub,
  env,
  logger,
  workspaceId,
  userId,
  conversationId,
  timelineEventId,
  kind,
  title,
  bodyPreview
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  env?: AppEnv | undefined
  logger?: AppLogger | undefined
  workspaceId: string
  userId: string
  conversationId?: string | null
  timelineEventId?: string | null
  kind: NotificationKind
  title: string
  bodyPreview: string
}): Promise<AgentNotificationDto | null> {
  const outcome = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [prefRow] = await tx
      .select()
      .from(agentNotificationPreferences)
      .where(
        and(
          eq(agentNotificationPreferences.workspaceId, workspaceId),
          eq(agentNotificationPreferences.userId, userId)
        )
      )
      .limit(1)

    const prefs = mapPreferencesRow(prefRow)
    if (!prefs.subscribedEvents.includes(kind)) {
      return null
    }

    const [inserted] = await tx
      .insert(agentNotifications)
      .values({
        id: generateUuidV7(),
        workspaceId,
        userId,
        conversationId: conversationId ?? null,
        timelineEventId: timelineEventId ?? null,
        kind,
        title,
        bodyPreview: bodyPreview.slice(0, 240)
      })
      .returning()

    if (!inserted) return null

    const subscriptions = prefs.desktopEnabled
      ? await tx
          .select()
          .from(agentPushSubscriptions)
          .where(
            and(
              eq(agentPushSubscriptions.workspaceId, workspaceId),
              eq(agentPushSubscriptions.userId, userId),
              inArray(agentPushSubscriptions.kind, ['web_push', 'expo'])
            )
          )
      : []

    const [userRow] =
      prefs.emailDigestMode === 'instant'
        ? await tx.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1)
        : []
    const [wsRow] =
      prefs.emailDigestMode === 'instant'
        ? await tx
            .select({ name: workspaces.name })
            .from(workspaces)
            .where(eq(workspaces.id, workspaceId))
            .limit(1)
        : []

    return {
      dto: mapNotificationRow(inserted),
      prefs,
      subscriptions,
      recipientEmail: userRow?.email ?? null,
      workspaceName: wsRow?.name ?? 'Subiza'
    }
  })

  if (!outcome) return null

  if (realtimeHub) {
    await realtimeHub.publishAgentNotification({
      workspaceId,
      userId,
      notification: outcome.dto
    })
  }

  // Send Web Push and Expo Push in the background without blocking caller transactions.
  if (outcome.prefs.desktopEnabled && outcome.subscriptions.length > 0) {
    const webSubscriptions = outcome.subscriptions.filter((sub) => sub.kind === 'web_push')
    const expoSubscriptions = outcome.subscriptions.filter((sub) => sub.kind === 'expo')

    if (env?.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && webSubscriptions.length > 0) {
      const vapid = {
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
        subject: env.VAPID_SUBJECT ?? `mailto:notifications@subiza.local`
      }
      const actionPath = outcome.dto.conversationId
        ? `/inbox/all_open/${outcome.dto.conversationId}`
        : '/notifications'

      void Promise.all(
        webSubscriptions.map(async (sub) => {
          if (!sub.p256dh || !sub.authSecret) return
          try {
            const res = await sendWebPushNotification({
              endpoint: sub.endpointOrToken,
              p256dh: sub.p256dh,
              authSecret: sub.authSecret,
              allowlist: env.SUBIZA_SSRF_ALLOWLIST,
              vapid,
              payload: {
                id: outcome.dto.id,
                kind: outcome.dto.kind,
                title: outcome.dto.title,
                body: outcome.dto.bodyPreview,
                url: actionPath
              }
            })
            if (res.gone) {
              await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
                await tx.delete(agentPushSubscriptions).where(eq(agentPushSubscriptions.id, sub.id))
              })
            }
          } catch (error) {
            logger?.warn(
              { err: error instanceof Error ? error.message : String(error) },
              'Web Push delivery failed'
            )
          }
        })
      )
    }

    const isTestEnv = env?.NODE_ENV === 'test' || process.env.NODE_ENV === 'test'
    if (expoSubscriptions.length > 0 && !isTestEnv) {
      const mobileUrl = outcome.dto.conversationId
        ? `/conversation/${outcome.dto.conversationId}`
        : '/notifications'
      const wsPublicId = toPublicId('workspace', workspaceId)

      void Promise.all(
        expoSubscriptions.map(async (sub) => {
          try {
            const response = await fetch('https://exp.host/--/api/v2/push/send', {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                'Accept-Encoding': 'gzip, deflate',
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                to: sub.endpointOrToken,
                sound: 'default',
                title: outcome.dto.title,
                body: outcome.dto.bodyPreview,
                data: {
                  notificationId: outcome.dto.id,
                  workspaceId: wsPublicId,
                  conversationId: outcome.dto.conversationId,
                  kind: outcome.dto.kind,
                  url: mobileUrl
                }
              })
            })

            if (!response.ok) return
            const payload = (await response.json().catch(() => null)) as {
              data?: { status?: string; details?: { error?: string } }
            } | null
            if (payload?.data?.details?.error === 'DeviceNotRegistered') {
              await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
                await tx.delete(agentPushSubscriptions).where(eq(agentPushSubscriptions.id, sub.id))
              })
            }
          } catch (error) {
            logger?.warn(
              { err: error instanceof Error ? error.message : String(error) },
              'Expo Push delivery failed'
            )
          }
        })
      )
    }
  }

  if (outcome.prefs.emailDigestMode === 'instant' && outcome.recipientEmail && env && logger) {
    const actionUrl = outcome.dto.conversationId
      ? `${env.PLATFORM_URL}/inbox/all_open/${outcome.dto.conversationId}`
      : `${env.PLATFORM_URL}/notifications`
    void renderAgentNotificationEmail({
      workspaceName: outcome.workspaceName,
      title: outcome.dto.title,
      bodyPreview: outcome.dto.bodyPreview,
      actionUrl
    })
      .then((rendered) =>
        sendSystemEmail({
          env,
          logger,
          to: outcome.recipientEmail as string,
          subject: `[${outcome.workspaceName}] ${outcome.dto.title}`,
          html: rendered.html,
          text: rendered.text,
          devLogContext: { kind: outcome.dto.kind, notificationId: outcome.dto.id }
        })
      )
      .catch((error) =>
        logger.warn(
          { err: error instanceof Error ? error.message : String(error) },
          'Failed to send agent notification email'
        )
      )
  }

  return outcome.dto
}

export async function listAgentNotifications({
  dbClients,
  workspaceId,
  userId,
  unreadOnly,
  limit
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  unreadOnly?: boolean
  limit: number
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const data = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const conditions = [
      eq(agentNotifications.workspaceId, workspaceId),
      eq(agentNotifications.userId, userId)
    ]
    if (unreadOnly) conditions.push(isNull(agentNotifications.readAt))

    const rows = await tx
      .select()
      .from(agentNotifications)
      .where(and(...conditions))
      .orderBy(desc(agentNotifications.createdAt))
      .limit(limit)

    const [unreadRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(agentNotifications)
      .where(
        and(
          eq(agentNotifications.workspaceId, workspaceId),
          eq(agentNotifications.userId, userId),
          isNull(agentNotifications.readAt)
        )
      )

    return {
      notifications: rows.map(mapNotificationRow),
      unreadCount: Number(unreadRow?.count ?? 0)
    }
  })

  return { ok: true as const, data }
}

export async function markNotificationRead({
  dbClients,
  workspaceId,
  userId,
  notificationId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  notificationId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(agentNotifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(agentNotifications.workspaceId, workspaceId),
          eq(agentNotifications.userId, userId),
          eq(agentNotifications.id, notificationId)
        )
      )
      .returning()
  )

  if (!updated)
    return { ok: false as const, statusCode: 404 as const, error: 'Notification not found' }
  return { ok: true as const, notification: mapNotificationRow(updated) }
}

export async function markAllNotificationsRead({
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

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(agentNotifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(agentNotifications.workspaceId, workspaceId),
          eq(agentNotifications.userId, userId),
          isNull(agentNotifications.readAt)
        )
      )
  )
  return { ok: true as const }
}

export async function getNotificationPreferences({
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

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(agentNotificationPreferences)
      .where(
        and(
          eq(agentNotificationPreferences.workspaceId, workspaceId),
          eq(agentNotificationPreferences.userId, userId)
        )
      )
      .limit(1)
    return found
  })

  return { ok: true as const, preferences: mapPreferencesRow(row) }
}

export async function updateNotificationPreferences({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: UpdateNotificationPreferencesInput
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const saved = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(agentNotificationPreferences)
      .where(
        and(
          eq(agentNotificationPreferences.workspaceId, workspaceId),
          eq(agentNotificationPreferences.userId, userId)
        )
      )
      .limit(1)

    const now = new Date()
    if (existing) {
      const [updated] = await tx
        .update(agentNotificationPreferences)
        .set({
          ...(input.desktopEnabled !== undefined ? { desktopEnabled: input.desktopEnabled } : {}),
          ...(input.soundEnabled !== undefined ? { soundEnabled: input.soundEnabled } : {}),
          ...(input.emailDigestMode !== undefined
            ? { emailDigestMode: input.emailDigestMode }
            : {}),
          ...(input.subscribedEvents !== undefined
            ? { subscribedEventsJson: input.subscribedEvents }
            : {}),
          updatedAt: now
        })
        .where(eq(agentNotificationPreferences.id, existing.id))
        .returning()
      return updated
    }

    const [created] = await tx
      .insert(agentNotificationPreferences)
      .values({
        id: generateUuidV7(),
        workspaceId,
        userId,
        desktopEnabled: input.desktopEnabled ?? true,
        soundEnabled: input.soundEnabled ?? true,
        emailDigestMode: input.emailDigestMode ?? 'off',
        subscribedEventsJson: input.subscribedEvents ?? DEFAULT_SUBSCRIBED_NOTIFICATION_EVENTS,
        createdAt: now,
        updatedAt: now
      })
      .returning()
    return created
  })

  return { ok: true as const, preferences: mapPreferencesRow(saved) }
}

export async function registerPushSubscription({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: RegisterPushSubscriptionInput
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    const [existing] = await tx
      .select()
      .from(agentPushSubscriptions)
      .where(
        and(
          eq(agentPushSubscriptions.workspaceId, workspaceId),
          eq(agentPushSubscriptions.userId, userId),
          eq(agentPushSubscriptions.endpointOrToken, input.endpointOrToken)
        )
      )
      .limit(1)

    if (existing) {
      const [updated] = await tx
        .update(agentPushSubscriptions)
        .set({
          kind: input.kind,
          p256dh: input.p256dh ?? null,
          authSecret: input.authSecret ?? null,
          deviceName: input.deviceName ?? existing.deviceName,
          lastSeenAt: now
        })
        .where(eq(agentPushSubscriptions.id, existing.id))
        .returning()
      return updated
    }

    const [created] = await tx
      .insert(agentPushSubscriptions)
      .values({
        id: generateUuidV7(),
        workspaceId,
        userId,
        kind: input.kind,
        endpointOrToken: input.endpointOrToken,
        p256dh: input.p256dh ?? null,
        authSecret: input.authSecret ?? null,
        deviceName: input.deviceName ?? null,
        lastSeenAt: now,
        createdAt: now
      })
      .returning()
    return created
  })

  if (!row)
    return { ok: false as const, statusCode: 500 as const, error: 'Could not save subscription' }
  return { ok: true as const, subscription: mapPushSubscriptionRow(row) }
}

export async function deletePushSubscription({
  dbClients,
  workspaceId,
  userId,
  subscriptionId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  subscriptionId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(agentPushSubscriptions)
      .where(
        and(
          eq(agentPushSubscriptions.workspaceId, workspaceId),
          eq(agentPushSubscriptions.userId, userId),
          eq(agentPushSubscriptions.id, subscriptionId)
        )
      )
  )
  return { ok: true as const }
}

export async function markConversationRead({
  dbClients,
  realtimeHub,
  workspaceId,
  userId,
  conversationId,
  lastReadSeq
}: {
  dbClients: DbClients
  realtimeHub?: RealtimeHub | undefined
  workspaceId: string
  userId: string
  conversationId: string
  lastReadSeq?: number | undefined
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }

  const found = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select({
        id: conversations.id,
        contactId: conversations.contactId,
        lastEventId: conversations.lastEventId
      })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv) return false

    let targetSeq = lastReadSeq
    if (targetSeq === undefined) {
      const [maxRow] = await tx
        .select({ maxSeq: sql<number>`COALESCE(MAX(${timelineEvents.seqNum}), 0)::bigint` })
        .from(timelineEvents)
        .where(
          and(
            eq(timelineEvents.workspaceId, workspaceId),
            eq(timelineEvents.conversationId, conversationId)
          )
        )
      targetSeq = Number(maxRow?.maxSeq ?? 0)
    }

    await tx
      .insert(conversationReadStates)
      .values({
        workspaceId,
        conversationId,
        userId,
        lastReadSeq: targetSeq,
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: [
          conversationReadStates.workspaceId,
          conversationReadStates.conversationId,
          conversationReadStates.userId
        ],
        set: {
          lastReadSeq: sql`GREATEST(${conversationReadStates.lastReadSeq}, ${targetSeq})`,
          updatedAt: new Date()
        }
      })

    // Customer-facing read receipts are separate from agent unread bookkeeping: they only
    // apply to public contact-authored messages up to the viewed sequence number.
    if (targetSeq > 0) {
      const readAt = new Date()
      await tx
        .update(timelineEvents)
        .set({ readAt, deliveryStatus: 'read' })
        .where(
          and(
            eq(timelineEvents.workspaceId, workspaceId),
            eq(timelineEvents.conversationId, conversationId),
            lte(timelineEvents.seqNum, targetSeq),
            eq(timelineEvents.actorType, 'contact'),
            eq(timelineEvents.visibility, 'public'),
            isNull(timelineEvents.readAt)
          )
        )
      return { read: true as const, targetSeq, readAt, contactId: conv.contactId }
    }
    return { read: false as const, targetSeq, readAt: null, contactId: conv.contactId }
  })

  if (!found)
    return { ok: false as const, statusCode: 404 as const, error: 'Conversation not found' }
  if (found.read && found.readAt && realtimeHub) {
    await realtimeHub.publishMessageRead({
      workspaceId,
      conversationId: toPublicId('conversation', conversationId),
      seqNum: found.targetSeq,
      readerType: 'agent',
      readAt: found.readAt.toISOString(),
      contactId: toPublicId('contact', found.contactId)
    })
  }
  return { ok: true as const }
}

export async function getInboxUnreadCounts({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<
  { ok: true; data: InboxUnreadCountsDto } | { ok: false; statusCode: 403; error: string }
> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const data = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [notifRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(agentNotifications)
      .where(
        and(
          eq(agentNotifications.workspaceId, workspaceId),
          eq(agentNotifications.userId, userId),
          isNull(agentNotifications.readAt)
        )
      )

    const mentionToken = `%@[${toPublicId('user', userId)}]%`
    const convRows = await tx
      .select({
        id: conversations.id,
        status: conversations.status,
        assigneeId: conversations.assigneeId,
        lastEventSeq: sql<number>`COALESCE((SELECT seq_num FROM timeline_events te WHERE te.id = ${conversations.lastEventId}), 0)::bigint`,
        lastReadSeq: sql<number>`COALESCE(${conversationReadStates.lastReadSeq}, 0)::bigint`,
        participating: sql<boolean>`(
          ${conversations.assigneeId} = ${userId}
          OR EXISTS (
            SELECT 1 FROM timeline_events te
            WHERE te.workspace_id = ${workspaceId}
              AND te.conversation_id = ${conversations.id}
              AND (te.actor_id = ${userId} OR te.body_markdown ILIKE ${mentionToken})
          )
        )`
      })
      .from(conversations)
      .leftJoin(
        conversationReadStates,
        and(
          eq(conversationReadStates.workspaceId, workspaceId),
          eq(conversationReadStates.conversationId, conversations.id),
          eq(conversationReadStates.userId, userId)
        )
      )
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          inArray(conversations.status, ['open', 'pending_ai', 'snoozed', 'resolved'])
        )
      )

    const byView = {
      my_inbox: 0,
      participating: 0,
      unassigned: 0,
      pending_ai: 0,
      snoozed: 0,
      all_open: 0,
      resolved: 0
    }
    let unreadConversations = 0

    for (const row of convRows) {
      const isUnread = Number(row.lastEventSeq) > Number(row.lastReadSeq)
      if (!isUnread) continue
      unreadConversations += 1

      if (row.status === 'resolved') {
        byView.resolved += 1
        continue
      }
      if (row.status === 'snoozed') {
        byView.snoozed += 1
      } else {
        byView.all_open += 1
        if (row.assigneeId === userId) byView.my_inbox += 1
        if (!row.assigneeId) byView.unassigned += 1
        if (row.status === 'pending_ai') byView.pending_ai += 1
      }
      if (row.participating) byView.participating += 1
    }

    return {
      unreadNotifications: Number(notifRow?.count ?? 0),
      unreadConversations,
      byView
    }
  })

  return { ok: true, data }
}
