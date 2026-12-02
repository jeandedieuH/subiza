import type { ConversationSummaryDto, TimelineEventDto, WsServerMessage } from '@subiza/shared'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import type { ConversationDetailResponse, ConversationListResponse } from '@/lib/api'
import { useInboxStore } from '@/stores/inbox-store'

function buildAgentWsUrl(workspaceId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws/agent?workspaceId=${encodeURIComponent(workspaceId)}`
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
      setLastSeq(event.seqNum)
      if (!workspaceId) return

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

      queryClient.setQueriesData<ConversationListResponse>(
        { queryKey: ['conversations', workspaceId] },
        (prev) => {
          if (!prev) return prev
          const idx = prev.conversations.findIndex((c) => c.id === conversation.id)
          if (idx === -1) return prev
          const nextList = [...prev.conversations]
          nextList[idx] = conversation
          return { ...prev, conversations: nextList }
        }
      )

      void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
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

    const connect = () => {
      if (disposed) return
      setWsStatus('connecting')
      const ws = new WebSocket(buildAgentWsUrl(workspaceId))
      wsRef.current = ws

      ws.addEventListener('open', () => {
        attempt = 0
        setWsStatus('connected')
        const currentSeq = useInboxStore.getState().lastSeq
        ws.send(JSON.stringify({ type: 'sync', lastSeq: currentSeq }))

        const currentConv = selectedConversationIdRef.current
        if (currentConv) {
          ws.send(JSON.stringify({ type: 'presence.viewing', conversationId: currentConv }))
        }

        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }))
          }
        }, 25_000)
      })

      ws.addEventListener('message', (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as WsServerMessage
          if (msg.type === 'timeline.event.created') {
            applyTimelineEvent(msg.event)
          } else if (msg.type === 'conversation.updated') {
            applyConversationUpdate(msg.conversation)
          } else if (msg.type === 'presence.viewing') {
            setViewers(msg.conversationId, msg.viewers)
          } else if (msg.type === 'presence.typing') {
            setTypers(msg.conversationId, msg.typers)
          } else if (msg.type === 'sync.batch') {
            setLastSeq(msg.lastSeq)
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
        wsRef.current = null
        if (disposed) {
          setWsStatus('disconnected')
          return
        }
        setWsStatus('disconnected')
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
      wsRef.current?.close()
      wsRef.current = null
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
