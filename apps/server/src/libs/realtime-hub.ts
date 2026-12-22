import {
  type AgentNotificationDto,
  type ConversationScope,
  type ConversationSummaryDto,
  type MessageDeliveryStatus,
  type PresenceUserDto,
  safeParsePublicId,
  type TimelineEventDto,
  type WidgetMessageDto,
  type WsServerMessage
} from '@subiza/shared'
import type { RealtimePubSub, RealtimePubSubEnvelope } from './pubsub'

export interface AgentSocketPermissions {
  userId: string
  conversationScope: ConversationScope
  teamIds: string[]
  allowedChannelIds: string[]
}

export interface RealtimeSocket {
  id: string
  send(data: string): void
  close(code?: number, reason?: string): void
  getBufferedAmount?: () => number
}

interface AgentSocketEntry {
  socket: RealtimeSocket
  workspaceId: string
  userId: string
  userName: string
  permissions?: AgentSocketPermissions | undefined
  subscribedConversations: Set<string>
  viewingConversationId: string | null
  lastSeenAt: number
}

interface WidgetSocketEntry {
  socket: RealtimeSocket
  workspaceId: string
  contactId: string
  contactName: string
  lastSeenAt: number
}

interface PresenceRecord {
  userId: string
  name: string
  actorType: 'agent' | 'contact'
  updatedAt: number
}

interface ViewingConversationEntry {
  workspaceId: string
  conversationId: string
  viewers: Map<string, PresenceRecord>
}

interface TypingConversationEntry {
  workspaceId: string
  conversationId: string
  contactId?: string | undefined
  typers: Map<string, PresenceRecord>
}

const VIEWING_TTL_MS = 35_000
const TYPING_TTL_MS = 6_000
const SOFT_BACKPRESSURE_BYTES = 128 * 1024
const HARD_BACKPRESSURE_BYTES = 512 * 1024

export function toWidgetMessage(event: TimelineEventDto): WidgetMessageDto {
  return {
    id: event.id,
    conversationId: event.conversationId,
    seqNum: event.seqNum,
    actorType: event.actorType,
    actorName: event.actorName,
    eventType: event.eventType,
    bodyMarkdown: event.bodyMarkdown,
    attachments: event.attachments.map((att) => ({
      ...att,
      url: `/api/v1/widget/attachments/${encodeURIComponent(att.id)}`
    })),
    replyToEventId: event.replyToEventId ?? null,
    deliveryStatus: event.deliveryStatus ?? null,
    deliveredAt: event.deliveredAt ?? null,
    readAt: event.readAt ?? null,
    ...(event.interactivePayload && Object.keys(event.interactivePayload).length > 0
      ? { interactivePayload: event.interactivePayload }
      : {}),
    createdAt: event.createdAt
  }
}

/**
 * In-memory WebSocket connection registry and presence tracker bridged to Postgres LISTEN/NOTIFY or Valkey.
 * Drops ephemeral presence frames first under outbound backpressure to protect memory under load.
 */
export class RealtimeHub {
  private readonly agentSockets = new Map<string, AgentSocketEntry>()
  private readonly workspaceAgents = new Map<string, Set<string>>()
  private readonly widgetSockets = new Map<string, WidgetSocketEntry>()
  private readonly workspaceWidgets = new Map<string, Set<string>>()
  private readonly contactWidgets = new Map<string, Set<string>>()
  private readonly contactDisconnectedAt = new Map<string, number>()
  private readonly viewingByConv = new Map<string, ViewingConversationEntry>()
  private readonly typingByConv = new Map<string, TypingConversationEntry>()
  private readonly conversationVisibilityMeta = new Map<
    string,
    { assigneeId: string | null; teamId: string | null; channel: string }
  >()
  private readonly unsubscribePubSub: () => void
  private readonly pubsub: RealtimePubSub
  private readonly cleanupTimer: ReturnType<typeof setInterval> | null

  constructor(pubsub: RealtimePubSub, options: { scheduleCleanup?: boolean } = {}) {
    this.pubsub = pubsub
    this.unsubscribePubSub = pubsub.subscribe((envelope) => {
      this.handlePubSubEnvelope(envelope)
    })
    this.cleanupTimer =
      options.scheduleCleanup === false
        ? null
        : setInterval(() => this.pruneExpiredPresence(), 5_000)
  }

  private contactKey(workspaceId: string, contactId: string): string {
    return `${workspaceId}:${contactId}`
  }

  private convPresenceKey(workspaceId: string, conversationId: string): string {
    return `${workspaceId}:${conversationId}`
  }

  private safeSend({
    socket,
    payload,
    isEphemeral
  }: {
    socket: RealtimeSocket
    payload: string
    isEphemeral: boolean
  }): boolean {
    const buffered = socket.getBufferedAmount ? socket.getBufferedAmount() : 0
    if (buffered > HARD_BACKPRESSURE_BYTES) {
      try {
        socket.close(1013, 'Slow consumer backpressure limit exceeded')
      } catch {
        // Ignore close failure
      }
      return false
    }
    if (isEphemeral && buffered > SOFT_BACKPRESSURE_BYTES) {
      // Drop stale typing/viewing frames before durable timeline events
      return true
    }

    try {
      socket.send(payload)
      return true
    } catch {
      return false
    }
  }

  getOnlineAgentCount(workspaceId: string): number {
    const socketIds = this.workspaceAgents.get(workspaceId)
    if (!socketIds || socketIds.size === 0) return 0
    const userIds = new Set<string>()
    for (const socketId of socketIds) {
      const entry = this.agentSockets.get(socketId)
      if (entry) userIds.add(entry.userId)
    }
    return userIds.size
  }

  isSupportOnline(workspaceId: string): boolean {
    return this.getOnlineAgentCount(workspaceId) > 0
  }

  private broadcastSupportPresence(workspaceId: string): void {
    const onlineAgents = this.getOnlineAgentCount(workspaceId)
    this.broadcastToWorkspaceWidgets(
      workspaceId,
      {
        type: 'presence.support',
        online: onlineAgents > 0,
        onlineAgents
      },
      true
    )
  }

  registerAgent({
    socket,
    workspaceId,
    userId,
    userName,
    permissions
  }: {
    socket: RealtimeSocket
    workspaceId: string
    userId: string
    userName: string
    permissions?: AgentSocketPermissions | undefined
  }): void {
    const wasOnline = this.isSupportOnline(workspaceId)
    this.agentSockets.set(socket.id, {
      socket,
      workspaceId,
      userId,
      userName,
      permissions,
      subscribedConversations: new Set(),
      viewingConversationId: null,
      lastSeenAt: Date.now()
    })

    let set = this.workspaceAgents.get(workspaceId)
    if (!set) {
      set = new Set()
      this.workspaceAgents.set(workspaceId, set)
    }
    set.add(socket.id)

    if (!wasOnline) {
      this.broadcastSupportPresence(workspaceId)
    }
  }

  unregisterAgent(socketId: string): void {
    const entry = this.agentSockets.get(socketId)
    if (!entry) return

    this.agentSockets.delete(socketId)
    const set = this.workspaceAgents.get(entry.workspaceId)
    if (set) {
      set.delete(socketId)
      if (set.size === 0) this.workspaceAgents.delete(entry.workspaceId)
    }

    if (entry.viewingConversationId) {
      this.clearViewer({
        workspaceId: entry.workspaceId,
        conversationId: entry.viewingConversationId,
        userId: entry.userId
      })
    }

    // Clear active typing entries only when the agent has no remaining socket in this workspace
    const hasAnotherAgentTab = Array.from(this.agentSockets.values()).some(
      (s) => s.workspaceId === entry.workspaceId && s.userId === entry.userId
    )
    if (!hasAnotherAgentTab) {
      const typerKey = `agent:${entry.userId}`
      for (const [presenceKey, convEntry] of this.typingByConv.entries()) {
        if (convEntry.workspaceId !== entry.workspaceId) continue
        if (!convEntry.typers.delete(typerKey)) continue
        const typers = this.getActiveTypers(convEntry.conversationId, convEntry.workspaceId)
        if (convEntry.typers.size === 0) this.typingByConv.delete(presenceKey)
        this.emitTypingUpdate({
          workspaceId: convEntry.workspaceId,
          conversationId: convEntry.conversationId,
          contactId: convEntry.contactId,
          typers,
          notifyWidget: true
        })
      }
    }

    if (!this.isSupportOnline(entry.workspaceId)) {
      this.broadcastSupportPresence(entry.workspaceId)
    }
  }

  registerWidget({
    socket,
    workspaceId,
    contactId,
    contactName
  }: {
    socket: RealtimeSocket
    workspaceId: string
    contactId: string
    contactName: string
  }): void {
    this.widgetSockets.set(socket.id, {
      socket,
      workspaceId,
      contactId,
      contactName,
      lastSeenAt: Date.now()
    })

    let wsSet = this.workspaceWidgets.get(workspaceId)
    if (!wsSet) {
      wsSet = new Set()
      this.workspaceWidgets.set(workspaceId, wsSet)
    }
    wsSet.add(socket.id)

    const key = this.contactKey(workspaceId, contactId)
    let set = this.contactWidgets.get(key)
    if (!set) {
      set = new Set()
      this.contactWidgets.set(key, set)
    }
    set.add(socket.id)
    this.contactDisconnectedAt.delete(key)

    const onlineAgents = this.getOnlineAgentCount(workspaceId)
    this.safeSend({
      socket,
      payload: JSON.stringify({
        type: 'presence.support',
        online: onlineAgents > 0,
        onlineAgents
      } satisfies WsServerMessage),
      isEphemeral: true
    })
  }

  unregisterWidget(socketId: string): void {
    const entry = this.widgetSockets.get(socketId)
    if (!entry) return

    this.widgetSockets.delete(socketId)
    const wsSet = this.workspaceWidgets.get(entry.workspaceId)
    if (wsSet) {
      wsSet.delete(socketId)
      if (wsSet.size === 0) this.workspaceWidgets.delete(entry.workspaceId)
    }

    const key = this.contactKey(entry.workspaceId, entry.contactId)
    const set = this.contactWidgets.get(key)
    if (set) {
      set.delete(socketId)
      if (set.size === 0) {
        this.contactWidgets.delete(key)
        this.contactDisconnectedAt.set(key, Date.now())
      }
    }
  }

  subscribeConversation(socketId: string, conversationId: string): void {
    const entry = this.agentSockets.get(socketId)
    if (!entry) return
    entry.subscribedConversations.add(conversationId)
  }

  unsubscribeConversation(socketId: string, conversationId: string): void {
    const entry = this.agentSockets.get(socketId)
    if (!entry) return
    entry.subscribedConversations.delete(conversationId)
  }

  setAgentViewing({
    socketId,
    conversationId
  }: {
    socketId: string
    conversationId: string | null
  }): void {
    const entry = this.agentSockets.get(socketId)
    if (!entry) return

    const previousConv = entry.viewingConversationId
    if (previousConv && previousConv !== conversationId) {
      this.clearViewer({
        workspaceId: entry.workspaceId,
        conversationId: previousConv,
        userId: entry.userId
      })
    }

    entry.viewingConversationId = conversationId
    entry.lastSeenAt = Date.now()

    if (!conversationId) return

    const key = this.convPresenceKey(entry.workspaceId, conversationId)
    let convEntry = this.viewingByConv.get(key)
    if (!convEntry) {
      convEntry = {
        workspaceId: entry.workspaceId,
        conversationId,
        viewers: new Map()
      }
      this.viewingByConv.set(key, convEntry)
    }
    convEntry.viewers.set(entry.userId, {
      userId: entry.userId,
      name: entry.userName,
      actorType: 'agent',
      updatedAt: Date.now()
    })

    this.emitViewingUpdate(entry.workspaceId, conversationId)
  }

  private clearViewer({
    workspaceId,
    conversationId,
    userId
  }: {
    workspaceId: string
    conversationId: string
    userId: string
  }): void {
    // Only clear if the same user doesn't have another open tab viewing the conversation
    const hasAnotherTab = Array.from(this.agentSockets.values()).some(
      (s) =>
        s.workspaceId === workspaceId &&
        s.userId === userId &&
        s.viewingConversationId === conversationId
    )
    if (hasAnotherTab) return

    const key = this.convPresenceKey(workspaceId, conversationId)
    const convEntry = this.viewingByConv.get(key)
    if (!convEntry) return
    if (convEntry.viewers.delete(userId)) {
      if (convEntry.viewers.size === 0) this.viewingByConv.delete(key)
      this.emitViewingUpdate(workspaceId, conversationId)
    }
  }

  private emitViewingUpdate(workspaceId: string, conversationId: string): void {
    const viewers = this.getActiveViewers(conversationId, workspaceId)
    if (this.pubsub.driver === 'valkey') {
      void this.pubsub
        .publish({
          kind: 'presence.viewing',
          workspaceId,
          conversationId,
          viewers
        })
        .catch(() => undefined)
      return
    }
    this.broadcastViewingLocal(workspaceId, conversationId, viewers)
  }

  private broadcastViewingLocal(
    workspaceId: string,
    conversationId: string,
    viewers: PresenceUserDto[]
  ): void {
    this.broadcastToWorkspaceAgents(
      workspaceId,
      {
        type: 'presence.viewing',
        conversationId,
        viewers
      },
      true
    )
  }

  private emitTypingUpdate({
    workspaceId,
    conversationId,
    contactId,
    typers,
    notifyWidget
  }: {
    workspaceId: string
    conversationId: string
    contactId?: string | undefined
    typers: PresenceUserDto[]
    notifyWidget: boolean
  }): void {
    if (this.pubsub.driver === 'valkey') {
      void this.pubsub
        .publish({
          kind: 'presence.typing',
          workspaceId,
          conversationId,
          contactId,
          typers,
          notifyWidget
        })
        .catch(() => undefined)
      return
    }
    this.broadcastTypingUpdateLocal({
      workspaceId,
      conversationId,
      contactId,
      typers,
      notifyWidget
    })
  }

  private broadcastTypingUpdateLocal({
    workspaceId,
    conversationId,
    contactId,
    typers,
    notifyWidget
  }: {
    workspaceId: string
    conversationId: string
    contactId?: string | undefined
    typers: PresenceUserDto[]
    notifyWidget: boolean
  }): void {
    this.broadcastToWorkspaceAgents(
      workspaceId,
      {
        type: 'presence.typing',
        conversationId,
        typers
      },
      true
    )

    if (notifyWidget && contactId) {
      // Only forward agent typing state to the customer widget; never echo contact typing back
      this.broadcastToContactSockets(
        workspaceId,
        contactId,
        {
          type: 'presence.typing',
          conversationId,
          typers: typers.filter((t) => t.actorType === 'agent')
        },
        true
      )
    }
  }

  setTyping({
    workspaceId,
    conversationId,
    userId,
    name,
    actorType,
    isTyping,
    contactId
  }: {
    workspaceId: string
    conversationId: string
    userId: string
    name: string
    actorType: 'agent' | 'contact'
    isTyping: boolean
    contactId?: string | undefined
  }): void {
    const key = this.convPresenceKey(workspaceId, conversationId)
    let convEntry = this.typingByConv.get(key)
    const effectiveContactId = contactId ?? convEntry?.contactId

    if (isTyping) {
      if (!convEntry) {
        convEntry = {
          workspaceId,
          conversationId,
          contactId: effectiveContactId,
          typers: new Map()
        }
        this.typingByConv.set(key, convEntry)
      } else if (effectiveContactId) {
        convEntry.contactId = effectiveContactId
      }
      convEntry.typers.set(`${actorType}:${userId}`, {
        userId,
        name,
        actorType,
        updatedAt: Date.now()
      })
    } else if (convEntry) {
      if (effectiveContactId) convEntry.contactId = effectiveContactId
      convEntry.typers.delete(`${actorType}:${userId}`)
      if (convEntry.typers.size === 0) this.typingByConv.delete(key)
    }

    const typers = this.getActiveTypers(conversationId, workspaceId)
    this.emitTypingUpdate({
      workspaceId,
      conversationId,
      contactId: effectiveContactId,
      typers,
      notifyWidget: actorType === 'agent'
    })
  }

  getActiveViewers(conversationId: string, workspaceId?: string): PresenceUserDto[] {
    const now = Date.now()
    if (workspaceId) {
      const convEntry = this.viewingByConv.get(this.convPresenceKey(workspaceId, conversationId))
      if (!convEntry) return []
      return Array.from(convEntry.viewers.values()).filter(
        (r) => now - r.updatedAt <= VIEWING_TTL_MS
      )
    }

    const results: PresenceUserDto[] = []
    for (const convEntry of this.viewingByConv.values()) {
      if (convEntry.conversationId !== conversationId) continue
      for (const r of convEntry.viewers.values()) {
        if (now - r.updatedAt <= VIEWING_TTL_MS) results.push(r)
      }
    }
    return results
  }

  getActiveTypers(conversationId: string, workspaceId?: string): PresenceUserDto[] {
    const now = Date.now()
    if (workspaceId) {
      const convEntry = this.typingByConv.get(this.convPresenceKey(workspaceId, conversationId))
      if (!convEntry) return []
      return Array.from(convEntry.typers.values()).filter((r) => now - r.updatedAt <= TYPING_TTL_MS)
    }

    const results: PresenceUserDto[] = []
    for (const convEntry of this.typingByConv.values()) {
      if (convEntry.conversationId !== conversationId) continue
      for (const r of convEntry.typers.values()) {
        if (now - r.updatedAt <= TYPING_TTL_MS) results.push(r)
      }
    }
    return results
  }

  private canEntryViewConversation(
    entry: AgentSocketEntry,
    conversationId?: string,
    explicitMeta?: { assigneeId?: string | null; teamId?: string | null; channel?: string | null }
  ): boolean {
    const perms = entry.permissions
    if (!perms) return true
    if (perms.conversationScope === 'all' && perms.allowedChannelIds.length === 0) return true

    const cachedMeta = conversationId
      ? this.conversationVisibilityMeta.get(this.convPresenceKey(entry.workspaceId, conversationId))
      : undefined
    const meta = explicitMeta ?? cachedMeta
    if (!meta) {
      return Boolean(conversationId && entry.subscribedConversations.has(conversationId))
    }

    if (
      perms.allowedChannelIds.length > 0 &&
      (!meta.channel || !perms.allowedChannelIds.includes(meta.channel))
    ) {
      return false
    }
    if (perms.conversationScope === 'all') return true
    const assigneeUuid = meta.assigneeId
      ? (safeParsePublicId('user', meta.assigneeId) ?? meta.assigneeId.toLowerCase())
      : null
    if (assigneeUuid === perms.userId.toLowerCase()) return true
    if (perms.conversationScope === 'assigned_only') return false
    if (perms.conversationScope === 'assigned_or_unassigned') return assigneeUuid === null
    if (perms.conversationScope === 'team') {
      const teamUuid = meta.teamId
        ? (safeParsePublicId('team', meta.teamId) ?? meta.teamId.toLowerCase())
        : null
      return teamUuid !== null && perms.teamIds.some((t) => t.toLowerCase() === teamUuid)
    }
    return true
  }

  private broadcastToWorkspaceAgents(
    workspaceId: string,
    message: WsServerMessage,
    isEphemeral: boolean,
    visibilityCheck?: {
      conversationId?: string
      meta?: { assigneeId?: string | null; teamId?: string | null; channel?: string | null }
    }
  ): void {
    const socketIds = this.workspaceAgents.get(workspaceId)
    if (!socketIds || socketIds.size === 0) return

    const serialized = JSON.stringify(message)
    for (const socketId of socketIds) {
      const entry = this.agentSockets.get(socketId)
      if (!entry) continue
      if (
        visibilityCheck &&
        !this.canEntryViewConversation(entry, visibilityCheck.conversationId, visibilityCheck.meta)
      ) {
        continue
      }
      const ok = this.safeSend({ socket: entry.socket, payload: serialized, isEphemeral })
      if (!ok) this.unregisterAgent(socketId)
    }
  }

  private broadcastToWorkspaceWidgets(
    workspaceId: string,
    message: WsServerMessage | Record<string, unknown>,
    isEphemeral: boolean
  ): void {
    const socketIds = this.workspaceWidgets.get(workspaceId)
    if (!socketIds || socketIds.size === 0) return

    const serialized = JSON.stringify(message)
    for (const socketId of socketIds) {
      const entry = this.widgetSockets.get(socketId)
      if (!entry) continue
      const ok = this.safeSend({ socket: entry.socket, payload: serialized, isEphemeral })
      if (!ok) this.unregisterWidget(socketId)
    }
  }

  private broadcastToContactSockets(
    workspaceId: string,
    contactId: string,
    message: WsServerMessage | Record<string, unknown>,
    isEphemeral: boolean
  ): void {
    const socketIds = this.contactWidgets.get(this.contactKey(workspaceId, contactId))
    if (!socketIds || socketIds.size === 0) return

    const serialized = JSON.stringify(message)
    for (const socketId of socketIds) {
      const entry = this.widgetSockets.get(socketId)
      if (!entry) continue
      const ok = this.safeSend({ socket: entry.socket, payload: serialized, isEphemeral })
      if (!ok) this.unregisterWidget(socketId)
    }
  }

  private handlePubSubEnvelope(envelope: RealtimePubSubEnvelope): void {
    if (envelope.kind === 'timeline.event.created') {
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'timeline.event.created',
          event: envelope.event
        },
        false,
        { conversationId: envelope.event.conversationId }
      )

      // Only public messages are forwarded to widget customers; internal notes stay strictly internal
      if (envelope.event.visibility === 'public') {
        const targetContactId =
          typeof envelope.event.channelMeta.contactId === 'string'
            ? envelope.event.channelMeta.contactId
            : null
        if (targetContactId) {
          this.broadcastToContactSockets(
            envelope.workspaceId,
            targetContactId,
            {
              type: 'timeline.event.created',
              message: toWidgetMessage(envelope.event)
            },
            false
          )
        }

        // Clear any leftover typing state once an agent posts a public reply
        if (envelope.event.actorType === 'agent' && envelope.event.actorId) {
          const presenceKey = this.convPresenceKey(
            envelope.workspaceId,
            envelope.event.conversationId
          )
          const convEntry = this.typingByConv.get(presenceKey)
          if (convEntry) {
            const rawActorId =
              safeParsePublicId('user', envelope.event.actorId) ?? envelope.event.actorId
            const deleted =
              convEntry.typers.delete(`agent:${rawActorId}`) ||
              convEntry.typers.delete(`agent:${envelope.event.actorId}`)
            if (deleted) {
              const contactId = targetContactId ?? convEntry.contactId
              const typers = this.getActiveTypers(
                envelope.event.conversationId,
                envelope.workspaceId
              )
              if (convEntry.typers.size === 0) {
                this.typingByConv.delete(presenceKey)
              }
              this.broadcastTypingUpdateLocal({
                workspaceId: envelope.workspaceId,
                conversationId: envelope.event.conversationId,
                contactId,
                typers,
                notifyWidget: true
              })
            }
          }
        }
      }
      return
    }

    if (envelope.kind === 'conversation.updated') {
      const cacheKey = this.convPresenceKey(envelope.workspaceId, envelope.conversation.id)
      this.conversationVisibilityMeta.set(cacheKey, {
        assigneeId: envelope.conversation.assigneeId,
        teamId: envelope.conversation.teamId,
        channel: envelope.conversation.channel
      })
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'conversation.updated',
          conversation: envelope.conversation
        },
        false,
        {
          conversationId: envelope.conversation.id,
          meta: {
            assigneeId: envelope.conversation.assigneeId,
            teamId: envelope.conversation.teamId,
            channel: envelope.conversation.channel
          }
        }
      )
      return
    }

    if (envelope.kind === 'sync.required') {
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        { type: 'sync.required', reason: envelope.reason },
        false
      )
      this.broadcastToWorkspaceWidgets(
        envelope.workspaceId,
        { type: 'sync.required', reason: envelope.reason },
        false
      )
      return
    }

    if (envelope.kind === 'presence.viewing') {
      this.broadcastViewingLocal(envelope.workspaceId, envelope.conversationId, envelope.viewers)
      return
    }

    if (envelope.kind === 'presence.typing') {
      this.broadcastTypingUpdateLocal({
        workspaceId: envelope.workspaceId,
        conversationId: envelope.conversationId,
        contactId: envelope.contactId,
        typers: envelope.typers,
        notifyWidget: envelope.notifyWidget
      })
      return
    }

    if (envelope.kind === 'ai.token.delta') {
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'ai.token.delta',
          conversationId: envelope.conversationId,
          turnId: envelope.turnId,
          delta: envelope.delta,
          ...(envelope.done !== undefined ? { done: envelope.done } : {})
        },
        true
      )
      return
    }

    if (envelope.kind === 'tool.approval.requested') {
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'tool.approval.requested',
          conversationId: envelope.conversationId,
          approvalId: envelope.approvalId,
          toolName: envelope.toolName,
          ...(envelope.serverName !== undefined ? { serverName: envelope.serverName } : {})
        },
        false
      )
      return
    }

    if (envelope.kind === 'notification.created') {
      this.broadcastToAgentUser(envelope.workspaceId, envelope.userId, {
        type: 'notification.created',
        notification: envelope.notification
      })
      return
    }

    if (envelope.kind === 'message.delivery') {
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'message.delivery',
          conversationId: envelope.conversationId,
          eventId: envelope.eventId,
          deliveryStatus: envelope.deliveryStatus,
          ...(envelope.deliveredAt !== undefined ? { deliveredAt: envelope.deliveredAt } : {}),
          ...(envelope.readAt !== undefined ? { readAt: envelope.readAt } : {})
        },
        true
      )
      return
    }

    if (envelope.kind === 'message.read') {
      const frame = {
        type: 'message.read' as const,
        conversationId: envelope.conversationId,
        seqNum: envelope.seqNum,
        readerType: envelope.readerType,
        readAt: envelope.readAt
      }
      this.broadcastToWorkspaceAgents(envelope.workspaceId, frame, true)
      if (envelope.readerType === 'agent' && envelope.contactId) {
        this.broadcastToContactSockets(envelope.workspaceId, envelope.contactId, frame, true)
      }
    }
  }

  private broadcastToAgentUser(
    workspaceId: string,
    userId: string,
    message: WsServerMessage
  ): void {
    const socketIds = this.workspaceAgents.get(workspaceId)
    if (!socketIds || socketIds.size === 0) return

    const targetUuid = safeParsePublicId('user', userId) ?? userId.toLowerCase()
    const serialized = JSON.stringify(message)
    for (const socketId of socketIds) {
      const entry = this.agentSockets.get(socketId)
      if (!entry) continue
      const entryUuid = safeParsePublicId('user', entry.userId) ?? entry.userId.toLowerCase()
      if (entryUuid !== targetUuid) continue
      const ok = this.safeSend({ socket: entry.socket, payload: serialized, isEphemeral: false })
      if (!ok) this.unregisterAgent(socketId)
    }
  }

  async publishTimelineEvent({
    workspaceId,
    event
  }: {
    workspaceId: string
    event: TimelineEventDto
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'timeline.event.created',
      workspaceId,
      event
    })
  }

  async publishConversationUpdated({
    workspaceId,
    conversation
  }: {
    workspaceId: string
    conversation: ConversationSummaryDto
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'conversation.updated',
      workspaceId,
      conversation
    })
  }

  async publishAiTokenDelta({
    workspaceId,
    conversationId,
    turnId,
    delta,
    done
  }: {
    workspaceId: string
    conversationId: string
    turnId: string
    delta: string
    done?: boolean | undefined
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'ai.token.delta',
      workspaceId,
      conversationId,
      turnId,
      delta,
      done
    })
  }

  async publishToolApprovalRequested({
    workspaceId,
    conversationId,
    approvalId,
    toolName,
    serverName
  }: {
    workspaceId: string
    conversationId: string
    approvalId: string
    toolName: string
    serverName?: string | undefined
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'tool.approval.requested',
      workspaceId,
      conversationId,
      approvalId,
      toolName,
      serverName
    })
  }

  async publishAgentNotification({
    workspaceId,
    userId,
    notification
  }: {
    workspaceId: string
    userId: string
    notification: AgentNotificationDto
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'notification.created',
      workspaceId,
      userId,
      notification
    })
  }

  async publishMessageDelivery({
    workspaceId,
    conversationId,
    eventId,
    deliveryStatus,
    deliveredAt,
    readAt
  }: {
    workspaceId: string
    conversationId: string
    eventId: string
    deliveryStatus: MessageDeliveryStatus
    deliveredAt?: string | null | undefined
    readAt?: string | null | undefined
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'message.delivery',
      workspaceId,
      conversationId,
      eventId,
      deliveryStatus,
      deliveredAt,
      readAt
    })
  }

  async publishMessageRead({
    workspaceId,
    conversationId,
    seqNum,
    readerType,
    readAt,
    contactId
  }: {
    workspaceId: string
    conversationId: string
    seqNum: number
    readerType: 'agent' | 'contact'
    readAt: string
    contactId?: string | undefined
  }): Promise<void> {
    await this.pubsub.publish({
      kind: 'message.read',
      workspaceId,
      conversationId,
      seqNum,
      readerType,
      readAt,
      contactId
    })
  }

  isWidgetContactOnline(workspaceId: string, contactId: string): boolean {
    const socketIds = this.contactWidgets.get(this.contactKey(workspaceId, contactId))
    return Boolean(socketIds && socketIds.size > 0)
  }

  getWidgetContactDisconnectedSince(workspaceId: string, contactId: string): Date | null {
    if (this.isWidgetContactOnline(workspaceId, contactId)) return null
    const timestamp = this.contactDisconnectedAt.get(this.contactKey(workspaceId, contactId))
    return timestamp ? new Date(timestamp) : null
  }

  getStats(): { agentConnections: number; widgetConnections: number } {
    return {
      agentConnections: this.agentSockets.size,
      widgetConnections: this.widgetSockets.size
    }
  }

  private pruneExpiredPresence(): void {
    const now = Date.now()
    for (const [presenceKey, convEntry] of this.viewingByConv.entries()) {
      let changed = false
      for (const [key, rec] of convEntry.viewers.entries()) {
        if (now - rec.updatedAt > VIEWING_TTL_MS) {
          convEntry.viewers.delete(key)
          changed = true
        }
      }
      if (convEntry.viewers.size === 0) this.viewingByConv.delete(presenceKey)
      if (changed) {
        this.emitViewingUpdate(convEntry.workspaceId, convEntry.conversationId)
      }
    }

    for (const [presenceKey, convEntry] of this.typingByConv.entries()) {
      let changed = false
      let agentExpired = false
      for (const [key, rec] of convEntry.typers.entries()) {
        if (now - rec.updatedAt > TYPING_TTL_MS) {
          convEntry.typers.delete(key)
          changed = true
          if (rec.actorType === 'agent') agentExpired = true
        }
      }
      const typers = this.getActiveTypers(convEntry.conversationId, convEntry.workspaceId)
      if (convEntry.typers.size === 0) this.typingByConv.delete(presenceKey)
      if (changed) {
        this.emitTypingUpdate({
          workspaceId: convEntry.workspaceId,
          conversationId: convEntry.conversationId,
          contactId: convEntry.contactId,
          typers,
          notifyWidget: agentExpired
        })
      }
    }
  }

  close(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer)
    this.unsubscribePubSub()
    for (const entry of this.agentSockets.values()) {
      try {
        entry.socket.close(1001, 'Server shutting down')
      } catch {
        // Ignore close errors
      }
    }
    for (const entry of this.widgetSockets.values()) {
      try {
        entry.socket.close(1001, 'Server shutting down')
      } catch {
        // Ignore close errors
      }
    }
    this.agentSockets.clear()
    this.workspaceAgents.clear()
    this.widgetSockets.clear()
    this.workspaceWidgets.clear()
    this.contactWidgets.clear()
    this.viewingByConv.clear()
    this.typingByConv.clear()
  }
}
