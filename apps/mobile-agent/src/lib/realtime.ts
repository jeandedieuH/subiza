import {
  type ConversationSummaryDto,
  type TimelineEventDto,
  wsServerMessageSchema
} from '@subiza/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import { useInboxStore } from '../stores/inbox-store'
import { useSessionStore } from '../stores/session-store'
import type { ConversationDetailResponse, ConversationListResponse } from './api-client'
import { buildAgentWsUrl } from './server-url'

/**
 * Maintains a resilient `/ws/agent` connection for the active workspace.
 * Authenticates via both `Authorization: Bearer` header (when supported by native WS)
 * and `?token=` query param fallback for proxies that strip upgrade headers.
 */
export function useAgentRealtime(activeConversationId: string | null = null) {
  const queryClient = useQueryClient()
  const serverUrl = useSessionStore((s) => s.serverUrl)
  const authToken = useSessionStore((s) => s.authToken)
  const workspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const setWsStatus = useInboxStore((s) => s.setWsStatus)
  const setLastSeq = useInboxStore((s) => s.setLastSeq)
  const setViewers = useInboxStore((s) => s.setViewers)
  const setTypers = useInboxStore((s) => s.setTypers)

  const wsRef = useRef<WebSocket | null>(null)
  const activeConversationIdRef = useRef<string | null>(activeConversationId)

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN && activeConversationId) {
      ws.send(JSON.stringify({ type: 'presence.viewing', conversationId: activeConversationId }))
    }
  }, [activeConversationId])

  const applyTimelineEvent = useCallback(
    (wsId: string, event: TimelineEventDto) => {
      setLastSeq(wsId, event.seqNum)
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', wsId, event.conversationId],
        (prev) => {
          if (!prev) return prev
          if (prev.events.some((e) => e.id === event.id)) return prev
          return {
            ...prev,
            events: [...prev.events, event].sort((a, b) => a.seqNum - b.seqNum),
            lastSeq: Math.max(prev.lastSeq, event.seqNum)
          }
        }
      )
      if (event.eventType === 'tool_approval_request') {
        void queryClient.invalidateQueries({
          queryKey: ['mcp-approvals', wsId, event.conversationId]
        })
      }
    },
    [queryClient, setLastSeq]
  )

  const applyConversationUpdate = useCallback(
    (wsId: string, conversation: ConversationSummaryDto) => {
      queryClient.setQueryData<ConversationDetailResponse>(
        ['conversation', wsId, conversation.id],
        (prev) => (prev ? { ...prev, conversation } : prev)
      )

      let updated = false
      queryClient.setQueriesData<ConversationListResponse>(
        { queryKey: ['conversations', wsId] },
        (prev) => {
          if (!prev) return prev
          const idx = prev.conversations.findIndex((c) => c.id === conversation.id)
          if (idx === -1) return prev
          updated = true
          const nextList = [...prev.conversations]
          nextList[idx] = conversation
          return { ...prev, conversations: nextList }
        }
      )

      if (!updated) {
        void queryClient.invalidateQueries({ queryKey: ['conversations', wsId] })
      }
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', wsId] })
    },
    [queryClient]
  )

  useEffect(() => {
    if (!workspaceId || !authToken) {
      setWsStatus('disconnected')
      return
    }

    let disposed = false
    let attempt = 0
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let pingTimer: ReturnType<typeof setInterval> | null = null
    let lastActivityAt = Date.now()

    const clearTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (pingTimer) {
        clearInterval(pingTimer)
        pingTimer = null
      }
    }

    const connect = () => {
      if (disposed) return
      clearTimers()
      setWsStatus('connecting')

      const wsUrl = buildAgentWsUrl(serverUrl, workspaceId, authToken)
      // React Native's WebSocket constructor accepts a 3rd options arg with headers in runtime;
      // cast to keep standard DOM WebSocket typings happy while sending Authorization too.
      const WsCtor = WebSocket as unknown as {
        new (
          url: string,
          protocols?: string | string[],
          options?: { headers?: Record<string, string> }
        ): WebSocket
      }
      const ws = new WsCtor(wsUrl, undefined, {
        headers: { Authorization: `Bearer ${authToken}` }
      })
      wsRef.current = ws

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) {
          ws.close()
          return
        }
        attempt = 0
        lastActivityAt = Date.now()
        setWsStatus('connected')

        const lastSeq = useInboxStore.getState().lastSeqByWorkspace[workspaceId] ?? 0
        ws.send(JSON.stringify({ type: 'sync', lastSeq }))

        const activeConv = activeConversationIdRef.current
        if (activeConv) {
          ws.send(JSON.stringify({ type: 'presence.viewing', conversationId: activeConv }))
        }

        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return
          if (Date.now() - lastActivityAt > 65_000) {
            ws.close()
            return
          }
          ws.send(JSON.stringify({ type: 'ping' }))
        }, 25_000)
      }

      ws.onmessage = (evt) => {
        if (wsRef.current !== ws) return
        lastActivityAt = Date.now()
        try {
          const parsed = wsServerMessageSchema.safeParse(JSON.parse(String(evt.data)))
          if (!parsed.success) return

          const msg = parsed.data
          if (msg.type === 'timeline.event.created') {
            applyTimelineEvent(workspaceId, msg.event)
          } else if (msg.type === 'conversation.updated') {
            applyConversationUpdate(workspaceId, msg.conversation)
          } else if (msg.type === 'presence.viewing') {
            setViewers(msg.conversationId, msg.viewers)
          } else if (msg.type === 'presence.typing') {
            setTypers(msg.conversationId, msg.typers)
          } else if (msg.type === 'message.read' || msg.type === 'message.delivery') {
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
                    const appliesToActor = msg.readerType === 'contact' ? 'agent' : 'contact'
                    const matchesActor =
                      appliesToActor === 'contact'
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
          }
        } catch {
          // Ignore malformed frame
        }
      }

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer)
          pingTimer = null
        }
        if (disposed || wsRef.current !== ws) return
        setWsStatus('disconnected')
        const delayMs = Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 400)
        attempt += 1
        reconnectTimer = setTimeout(connect, delayMs)
      }
    }

    connect()

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && !disposed) {
        const ws = wsRef.current
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          attempt = 0
          connect()
        }
      }
    })

    return () => {
      disposed = true
      clearTimers()
      appStateSub.remove()
      const ws = wsRef.current
      wsRef.current = null
      ws?.close()
      setWsStatus('disconnected')
    }
  }, [
    applyConversationUpdate,
    applyTimelineEvent,
    authToken,
    queryClient,
    serverUrl,
    setTypers,
    setViewers,
    setWsStatus,
    workspaceId
  ])
}
