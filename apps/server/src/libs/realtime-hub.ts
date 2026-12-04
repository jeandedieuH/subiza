import type {
  ConversationSummaryDto,
  PresenceUserDto,
  TimelineEventDto,
  WidgetMessageDto,
  WsServerMessage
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
  private readonly contactWidgets = new Map<string, Set<string>>()
  private readonly viewingByConv = new Map<string, Map<string, PresenceRecord>>()
  private readonly typingByConv = new Map<string, Map<string, PresenceRecord>>()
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

    const key = this.contactKey(workspaceId, contactId)
    let set = this.contactWidgets.get(key)
    if (!set) {
      set = new Set()
      this.contactWidgets.set(key, set)
    }
    set.add(socket.id)
  }

  unregisterWidget(socketId: string): void {
    const entry = this.widgetSockets.get(socketId)
    if (!entry) return

    this.widgetSockets.delete(socketId)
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
    let map = this.typingByConv.get(conversationId)
    if (isTyping) {
      if (!map) {
        map = new Map()
        this.typingByConv.set(conversationId, map)
      }
      map.set(`${actorType}:${userId}`, {
        userId,
        name,
        actorType,
        updatedAt: Date.now()
      })
    } else if (map) {
      map.delete(`${actorType}:${userId}`)
      if (map.size === 0) this.typingByConv.delete(conversationId)
    }

    const typers = this.getActiveTypers(conversationId)
    const msg: WsServerMessage = {
      type: 'presence.typing',
      conversationId,
      typers
    }
    this.broadcastToWorkspaceAgents(workspaceId, msg, true)

    if (contactId) {
      this.broadcastToContactSockets(workspaceId, contactId, msg, true)
    }
  }

  getActiveViewers(conversationId: string): PresenceUserDto[] {
    const now = Date.now()
    const map = this.viewingByConv.get(conversationId)
    if (!map) return []
    return Array.from(map.values()).filter((r) => now - r.updatedAt <= VIEWING_TTL_MS)
  }

  getActiveTypers(conversationId: string): PresenceUserDto[] {
    const now = Date.now()
    const map = this.typingByConv.get(conversationId)
    if (!map) return []
    return Array.from(map.values()).filter((r) => now - r.updatedAt <= TYPING_TTL_MS)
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
    for (const [convId, map] of this.typingByConv.entries()) {
      let changed = false
      for (const [key, rec] of map.entries()) {
        if (now - rec.updatedAt > TYPING_TTL_MS) {
          map.delete(key)
          changed = true
        }
      }
      if (map.size === 0) this.typingByConv.delete(convId)
      if (changed) {
        // Best-effort clear broadcast to any agent viewing that conversation
        for (const wsId of this.workspaceAgents.keys()) {
          this.broadcastToWorkspaceAgents(
            wsId,
            {
              type: 'presence.typing',
              conversationId: convId,
              typers: this.getActiveTypers(convId)
            },
            true
          )
        }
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
    this.contactWidgets.clear()
    this.viewingByConv.clear()
    this.typingByConv.clear()
  }
}
