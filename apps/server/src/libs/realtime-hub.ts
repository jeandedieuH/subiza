import {
  type ConversationSummaryDto,
  type PresenceUserDto,
  safeParsePublicId,
  type TimelineEventDto,
  type WidgetMessageDto,
  type WsServerMessage
} from '@subiza/shared'
import type { RealtimePubSub, RealtimePubSubEnvelope } from './pubsub'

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

interface TypingConversationEntry {
  workspaceId: string
  contactId?: string | undefined
  typers: Map<string, PresenceRecord>
}

const VIEWING_TTL_MS = 35_000
const TYPING_TTL_MS = 6_000
const SOFT_BACKPRESSURE_BYTES = 128 * 1024
const HARD_BACKPRESSURE_BYTES = 512 * 1024

function toWidgetMessage(event: TimelineEventDto): WidgetMessageDto {
  return {
    id: event.id,
    conversationId: event.conversationId,
    seqNum: event.seqNum,
    actorType: event.actorType,
    actorName: event.actorName,
    eventType: event.eventType,
    bodyMarkdown: event.bodyMarkdown,
    attachments: event.attachments,
    createdAt: event.createdAt
  }
}

/**
 * In-memory WebSocket connection registry and presence tracker bridged to Postgres LISTEN/NOTIFY.
 * Drops ephemeral presence frames first under outbound backpressure to protect memory under load.
 */
export class RealtimeHub {
  private readonly agentSockets = new Map<string, AgentSocketEntry>()
  private readonly workspaceAgents = new Map<string, Set<string>>()
  private readonly widgetSockets = new Map<string, WidgetSocketEntry>()
  private readonly workspaceWidgets = new Map<string, Set<string>>()
  private readonly contactWidgets = new Map<string, Set<string>>()
  private readonly viewingByConv = new Map<string, Map<string, PresenceRecord>>()
  private readonly typingByConv = new Map<string, TypingConversationEntry>()
  private readonly unsubscribePubSub: () => void
  private readonly pubsub: RealtimePubSub
  private readonly cleanupTimer: ReturnType<typeof setInterval>

  constructor(pubsub: RealtimePubSub) {
    this.pubsub = pubsub
    this.unsubscribePubSub = pubsub.subscribe((envelope) => {
      this.handlePubSubEnvelope(envelope)
    })
    this.cleanupTimer = setInterval(() => this.pruneExpiredPresence(), 5_000)
  }

  private contactKey(workspaceId: string, contactId: string): string {
    return `${workspaceId}:${contactId}`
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
    userName
  }: {
    socket: RealtimeSocket
    workspaceId: string
    userId: string
    userName: string
  }): void {
    const wasOnline = this.isSupportOnline(workspaceId)
    this.agentSockets.set(socket.id, {
      socket,
      workspaceId,
      userId,
      userName,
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
      for (const [convId, convEntry] of this.typingByConv.entries()) {
        if (convEntry.workspaceId !== entry.workspaceId) continue
        if (!convEntry.typers.delete(typerKey)) continue
        const typers = this.getActiveTypers(convId)
        if (convEntry.typers.size === 0) this.typingByConv.delete(convId)
        this.broadcastTypingUpdate({
          workspaceId: convEntry.workspaceId,
          conversationId: convId,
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
      if (set.size === 0) this.contactWidgets.delete(key)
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

    let map = this.viewingByConv.get(conversationId)
    if (!map) {
      map = new Map()
      this.viewingByConv.set(conversationId, map)
    }
    map.set(entry.userId, {
      userId: entry.userId,
      name: entry.userName,
      actorType: 'agent',
      updatedAt: Date.now()
    })

    this.broadcastViewing(entry.workspaceId, conversationId)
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

    const map = this.viewingByConv.get(conversationId)
    if (!map) return
    if (map.delete(userId)) {
      if (map.size === 0) this.viewingByConv.delete(conversationId)
      this.broadcastViewing(workspaceId, conversationId)
    }
  }

  private broadcastTypingUpdate({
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
    let convEntry = this.typingByConv.get(conversationId)
    const effectiveContactId = contactId ?? convEntry?.contactId

    if (isTyping) {
      if (!convEntry) {
        convEntry = {
          workspaceId,
          contactId: effectiveContactId,
          typers: new Map()
        }
        this.typingByConv.set(conversationId, convEntry)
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
      if (convEntry.typers.size === 0) this.typingByConv.delete(conversationId)
    }

    const typers = this.getActiveTypers(conversationId)
    this.broadcastTypingUpdate({
      workspaceId,
      conversationId,
      contactId: effectiveContactId,
      typers,
      notifyWidget: actorType === 'agent'
    })
  }

  getActiveViewers(conversationId: string): PresenceUserDto[] {
    const now = Date.now()
    const map = this.viewingByConv.get(conversationId)
    if (!map) return []
    return Array.from(map.values()).filter((r) => now - r.updatedAt <= VIEWING_TTL_MS)
  }

  getActiveTypers(conversationId: string): PresenceUserDto[] {
    const now = Date.now()
    const convEntry = this.typingByConv.get(conversationId)
    if (!convEntry) return []
    return Array.from(convEntry.typers.values()).filter((r) => now - r.updatedAt <= TYPING_TTL_MS)
  }

  private broadcastViewing(workspaceId: string, conversationId: string): void {
    const viewers = this.getActiveViewers(conversationId)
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

  private broadcastToWorkspaceAgents(
    workspaceId: string,
    message: WsServerMessage,
    isEphemeral: boolean
  ): void {
    const socketIds = this.workspaceAgents.get(workspaceId)
    if (!socketIds || socketIds.size === 0) return

    const serialized = JSON.stringify(message)
    for (const socketId of socketIds) {
      const entry = this.agentSockets.get(socketId)
      if (!entry) continue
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
        false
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
          const convEntry = this.typingByConv.get(envelope.event.conversationId)
          if (convEntry) {
            const rawActorId =
              safeParsePublicId('user', envelope.event.actorId) ?? envelope.event.actorId
            const deleted =
              convEntry.typers.delete(`agent:${rawActorId}`) ||
              convEntry.typers.delete(`agent:${envelope.event.actorId}`)
            if (deleted) {
              const contactId = targetContactId ?? convEntry.contactId
              const typers = this.getActiveTypers(envelope.event.conversationId)
              if (convEntry.typers.size === 0) {
                this.typingByConv.delete(envelope.event.conversationId)
              }
              this.broadcastTypingUpdate({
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
      this.broadcastToWorkspaceAgents(
        envelope.workspaceId,
        {
          type: 'conversation.updated',
          conversation: envelope.conversation
        },
        false
      )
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

  getStats(): { agentConnections: number; widgetConnections: number } {
    return {
      agentConnections: this.agentSockets.size,
      widgetConnections: this.widgetSockets.size
    }
  }

  private pruneExpiredPresence(): void {
    const now = Date.now()
    for (const [convId, convEntry] of this.typingByConv.entries()) {
      let changed = false
      let agentExpired = false
      for (const [key, rec] of convEntry.typers.entries()) {
        if (now - rec.updatedAt > TYPING_TTL_MS) {
          convEntry.typers.delete(key)
          changed = true
          if (rec.actorType === 'agent') agentExpired = true
        }
      }
      const typers = this.getActiveTypers(convId)
      if (convEntry.typers.size === 0) this.typingByConv.delete(convId)
      if (changed) {
        this.broadcastTypingUpdate({
          workspaceId: convEntry.workspaceId,
          conversationId: convId,
          contactId: convEntry.contactId,
          typers,
          notifyWidget: agentExpired
        })
      }
    }
  }

  close(): void {
    clearInterval(this.cleanupTimer)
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
