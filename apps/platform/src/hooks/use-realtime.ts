import {
  type ConversationSummaryDto,
  type NotificationPreferencesDto,
  type TimelineEventDto,
  wsServerMessageSchema
} from '@subiza/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { playNotificationChime } from '@/components/notifications/notification-sound'
import {
  apiOrigin,
  type ConversationDetailResponse,
  type ConversationListResponse
} from '@/lib/api'
import { useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

function buildAgentWsUrl(workspaceId: string): string {
  const base = new URL(apiOrigin)
  const protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${base.host}/ws/agent?workspaceId=${encodeURIComponent(workspaceId)}`
}

export function useRealtimeSync(workspaceId: string | null, selectedConversationId: string | null) {
  const queryClient = useQueryClient()
  const wsRef = useRef<WebSocket | null>(null)
  const selectedConversationIdRef = useRef(selectedConversationId)
  const setWsStatus = useInboxStore((s) => s.setWsStatus)
  const setLastSeq = useInboxStore((s) => s.setLastSeq)
  const setViewers = useInboxStore((s) => s.setViewers)
  const setTypers = useInboxStore((s) => s.setTypers)

  useEffect(() => {
    selectedConversationIdRef.current = selectedConversationId
  }, [selectedConversationId])

  const applyTimelineEvent = useCallback(
    (event: TimelineEventDto) => {
      if (!workspaceId) return
      setLastSeq(workspaceId, event.seqNum)

      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', workspaceId, event.conversationId],
        (prev) => {
          if (!prev) return prev
          const exists = prev.events.some((e) => e.id === event.id)
          if (exists) return prev
          return {
            ...prev,
            events: [...prev.events, event].sort((a, b) => a.seqNum - b.seqNum),
            lastSeq: Math.max(prev.lastSeq, event.seqNum)
          }
        }
      )
    },
    [queryClient, setLastSeq, workspaceId]
  )

  const applyConversationUpdate = useCallback(
    (conversation: ConversationSummaryDto) => {
      if (!workspaceId) return

      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', workspaceId, conversation.id],
        (prev) => (prev ? { ...prev, conversation } : prev)
      )

      let updatedInCache = false
      queryClient.setQueriesData<ConversationListResponse>(
        { queryKey: ['conversations', workspaceId] },
        (prev) => {
          if (!prev) return prev
          const idx = prev.conversations.findIndex((c) => c.id === conversation.id)
          if (idx === -1) return prev
          updatedInCache = true
          const nextList = [...prev.conversations]
          nextList[idx] = conversation
          return { ...prev, conversations: nextList }
        }
      )

      if (!updatedInCache) {
        void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
      }
    },
    [queryClient, workspaceId]
  )

  useEffect(() => {
    if (!workspaceId) {
      setWsStatus('disconnected')
      return
    }

    let disposed = false
    let attempt = 0
    let reconnectTimer: number | null = null
    let pingTimer: number | null = null
    let lastActivityAt = Date.now()

    const connect = () => {
      if (disposed) return
      setWsStatus('connecting')
      const ws = new WebSocket(buildAgentWsUrl(workspaceId))
      wsRef.current = ws

      ws.addEventListener('open', () => {
        if (disposed || wsRef.current !== ws) {
          ws.close()
          return
        }
        attempt = 0
        lastActivityAt = Date.now()
        setWsStatus('connected')
        const currentSeq = useInboxStore.getState().lastSeqByWorkspace[workspaceId] ?? 0
        ws.send(JSON.stringify({ type: 'sync', lastSeq: currentSeq }))

        const currentConv = selectedConversationIdRef.current
        if (currentConv) {
          ws.send(JSON.stringify({ type: 'presence.viewing', conversationId: currentConv }))
        }

        pingTimer = window.setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return
          if (Date.now() - lastActivityAt > 65_000) {
            ws.close()
            return
          }
          ws.send(JSON.stringify({ type: 'ping' }))
        }, 25_000)
      })

      ws.addEventListener('message', (evt) => {
        if (wsRef.current !== ws) return
        lastActivityAt = Date.now()
        try {
          const rawJson: unknown = JSON.parse(String(evt.data))
          const parsed = wsServerMessageSchema.safeParse(rawJson)
          if (!parsed.success) return

          const msg = parsed.data
          if (msg.type === 'timeline.event.created') {
            applyTimelineEvent(msg.event)
          } else if (msg.type === 'conversation.updated') {
            applyConversationUpdate(msg.conversation)
          } else if (msg.type === 'presence.viewing') {
            setViewers(msg.conversationId, msg.viewers)
          } else if (msg.type === 'presence.typing') {
            setTypers(msg.conversationId, msg.typers)
          } else if (msg.type === 'message.read' || msg.type === 'message.delivery') {
            // Delivery receipts mutate existing timeline rows rather than creating events, so
            // update the cached conversation detail in place to keep the UI realtime.
            queryClient.setQueryData<ConversationDetailResponse>(
              ['conversation', workspaceId, msg.conversationId],
              (prev) => {
                if (!prev) return prev
                return {
                  ...prev,
                  events: prev.events.map((event) => {
                    if (msg.type === 'message.delivery') {
                      return event.id === msg.eventId
                        ? {
                            ...event,
                            deliveryStatus: msg.deliveryStatus,
                            deliveredAt: msg.deliveredAt ?? event.deliveredAt,
                            readAt: msg.readAt ?? event.readAt
                          }
                        : event
                    }
                    const appliesToActorType = msg.readerType === 'contact' ? 'agent' : 'contact'
                    const matchesActor =
                      appliesToActorType === 'contact'
                        ? event.actorType === 'contact'
                        : event.actorType === 'agent' || event.actorType === 'ai_agent'
                    return matchesActor && event.seqNum <= msg.seqNum
                      ? { ...event, deliveryStatus: 'read', readAt: msg.readAt }
                      : event
                  })
                }
              }
            )
          } else if (msg.type === 'notification.created') {
            void queryClient.invalidateQueries({ queryKey: ['notifications', workspaceId] })
            void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', workspaceId] })
            const cachedPrefs = queryClient.getQueryData<{
              preferences: NotificationPreferencesDto
            }>(['notification-preferences', workspaceId])
            const prefs = cachedPrefs?.preferences
            if (prefs?.soundEnabled ?? true) {
              playNotificationChime()
            }
            if (
              (prefs?.desktopEnabled ?? true) &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted' &&
              document.hidden
            ) {
              new Notification(msg.notification.title, {
                body: msg.notification.bodyPreview,
                icon: '/images/icon-trimmed.png'
              })
            } else {
              toast.info(msg.notification.title, msg.notification.bodyPreview)
            }
          } else if (msg.type === 'sync.batch') {
            setLastSeq(workspaceId, msg.lastSeq)
            for (const event of msg.events) {
              applyTimelineEvent(event)
            }
            if (msg.events.length > 0) {
              void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
            }
          } else if (msg.type === 'sync.required') {
            void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
            const currentConv = selectedConversationIdRef.current
            if (currentConv) {
              void queryClient.invalidateQueries({
                queryKey: ['conversation', workspaceId, currentConv]
              })
            }
          }
        } catch {
          // Ignore malformed WS payloads
        }
      })

      ws.addEventListener('close', () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer)
          pingTimer = null
        }
        if (wsRef.current !== ws) return
        wsRef.current = null
        setWsStatus('disconnected')
        if (disposed) return
        const delay = Math.min(15_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 400)
        attempt += 1
        reconnectTimer = window.setTimeout(connect, delay)
      })
    }

    connect()

    return () => {
      disposed = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (pingTimer !== null) window.clearInterval(pingTimer)
      const current = wsRef.current
      wsRef.current = null
      current?.close()
    }
  }, [
    applyConversationUpdate,
    applyTimelineEvent,
    queryClient,
    setLastSeq,
    setTypers,
    setViewers,
    setWsStatus,
    workspaceId
  ])

  // Broadcast active viewing conversation whenever selection changes
  useEffect(() => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ type: 'presence.viewing', conversationId: selectedConversationId }))
  }, [selectedConversationId])

  const sendTyping = useCallback((conversationId: string, isTyping: boolean) => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ type: 'presence.typing', conversationId, isTyping }))
  }, [])

  return { sendTyping }
}
