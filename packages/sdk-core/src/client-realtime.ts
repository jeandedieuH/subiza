import type { SubizaMessage, SubizaTypingActor } from './client-types'

/**
 * Realtime transport for the `/ws/widget` protocol.
 *
 * Owns the socket lifecycle completely: initial sync by `lastSeq`, ping
 * keepalive, exponential-backoff reconnect with jitter, and token refresh per
 * reconnect attempt through the injected `getToken` callback. Consumers only
 * subscribe to typed events and send presence frames.
 */

export type SubizaRealtimeEvent =
  /** Socket connectivity changed; poll-based fallback should key off this. */
  | { type: 'connection'; connected: boolean }
  /** A live public timeline event for this contact. */
  | { type: 'message.created'; message: SubizaMessage }
  /** Catch-up batch answering our sync request after (re)connect. */
  | { type: 'sync.batch'; events: SubizaMessage[]; lastSeq: number }
  /** Server cannot diff-sync (gap too large) — consumers must refetch over REST. */
  | { type: 'sync.required'; reason: string }
  /** Snapshot of currently typing actors in a conversation; agents only. */
  | { type: 'typing'; conversationId: string; typers: SubizaTypingActor[] }
  /** An agent read the conversation up to `seqNum` (contact reads are not echoed). */
  | {
      type: 'message.read'
      conversationId: string
      seqNum: number
      readerType: 'agent' | 'contact'
      readAt: string
    }
  /** Workspace support presence changed. */
  | { type: 'support.presence'; online: boolean; onlineAgents: number }
  /** Server-side error frame or unparseable payload. */
  | { type: 'error'; message: string }

export type SubizaRealtimeListener = (event: SubizaRealtimeEvent) => void

/** Minimal structural contract of the DOM/RN WebSocket — both satisfy it. */
export interface WebSocketLike {
  readonly readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: never) => void
  ): void
  removeEventListener?(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: never) => void
  ): void
}

export type WebSocketConstructor = new (url: string) => WebSocketLike

export interface SubizaRealtime {
  readonly connected: boolean
  /** Current sync cursor; advances as live frames arrive. */
  readonly lastSeq: number
  subscribe(listener: SubizaRealtimeListener): () => void
  sendTyping(input: { conversationId: string; isTyping: boolean }): void
  sendReadReceipt(input: { conversationId: string; seqNum: number }): boolean
  /** Advances the sync cursor (e.g. after init or REST refresh) without regressing it. */
  advanceLastSeq(seq: number): void
  /** Permanently closes the connection; no further reconnects. */
  close(): void
}

const PING_INTERVAL_MS = 25_000
const MAX_BACKOFF_MS = 15_000
const BASE_BACKOFF_MS = 500

function buildWidgetWsUrl(apiUrl: string, token: string): string {
  const base = apiUrl
    .trim()
    .replace(/^http(s?):\/\//i, 'ws$1://')
    .replace(/\/+$/, '')
  return `${base}/ws/widget?token=${encodeURIComponent(token)}`
}

export function createRealtimeConnection({
  apiUrl,
  getToken,
  initialLastSeq = 0,
  webSocketConstructor,
  onAuthFailure,
  scheduler = {
    setTimeout: (fn, ms) => setTimeout(fn, ms) as never,
    clearTimeout: (id) => clearTimeout(id as never),
    setInterval: (fn, ms) => setInterval(fn, ms) as never,
    clearInterval: (id) => clearInterval(id as never)
  }
}: {
  apiUrl: string
  /** Invoked before every connect attempt — implementations must return a valid token. */
  getToken: () => Promise<string>
  initialLastSeq?: number
  /** Injectable for tests and exotic runtimes; defaults to the global WebSocket. */
  webSocketConstructor?: WebSocketConstructor
  /** Server rejected the token (close 1008) — the session layer force-renews. */
  onAuthFailure?: () => void
  /** Timer injection point for deterministic tests. */
  scheduler?: {
    setTimeout: (fn: () => void, ms: number) => unknown
    clearTimeout: (id: unknown) => void
    setInterval: (fn: () => void, ms: number) => unknown
    clearInterval: (id: unknown) => void
  }
}): SubizaRealtime {
  const listeners = new Set<SubizaRealtimeListener>()
  let socket: WebSocketLike | null = null
  let closed = false
  let isConnected = false
  let lastSeq = initialLastSeq
  let attempt = 0
  let reconnectTimer: unknown = null
  let pingTimer: unknown = null
  let connectGeneration = 0

  function emit(event: SubizaRealtimeEvent) {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // Listener errors must never break protocol processing.
      }
    }
  }

  function setConnected(connected: boolean) {
    if (isConnected === connected) return
    isConnected = connected
    emit({ type: 'connection', connected })
  }

  function clearPing() {
    if (pingTimer !== null) {
      scheduler.clearInterval(pingTimer)
      pingTimer = null
    }
  }

  function clearReconnect() {
    if (reconnectTimer !== null) {
      scheduler.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer !== null) return
    const delay =
      Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt) + Math.floor(Math.random() * 400)
    attempt += 1
    reconnectTimer = scheduler.setTimeout(() => {
      reconnectTimer = null
      void connect()
    }, delay)
  }

  function handleFrame(raw: string) {
    let data: Record<string, unknown>
    try {
      data = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }
    switch (data.type) {
      case 'timeline.event.created': {
        const message = data.message as SubizaMessage | undefined
        if (!message) return
        lastSeq = Math.max(lastSeq, message.seqNum)
        emit({ type: 'message.created', message })
        return
      }
      case 'sync.batch': {
        const events = Array.isArray(data.events) ? (data.events as SubizaMessage[]) : []
        const batchLastSeq = typeof data.lastSeq === 'number' ? data.lastSeq : lastSeq
        lastSeq = Math.max(lastSeq, batchLastSeq)
        emit({ type: 'sync.batch', events, lastSeq: batchLastSeq })
        return
      }
      case 'sync.required': {
        emit({ type: 'sync.required', reason: typeof data.reason === 'string' ? data.reason : '' })
        return
      }
      case 'presence.typing': {
        const typers = Array.isArray(data.typers) ? (data.typers as SubizaTypingActor[]) : []
        emit({ type: 'typing', conversationId: String(data.conversationId ?? ''), typers })
        return
      }
      case 'message.read': {
        emit({
          type: 'message.read',
          conversationId: String(data.conversationId ?? ''),
          seqNum: typeof data.seqNum === 'number' ? data.seqNum : 0,
          readerType: data.readerType === 'contact' ? 'contact' : 'agent',
          readAt: typeof data.readAt === 'string' ? data.readAt : new Date().toISOString()
        })
        return
      }
      case 'presence.support': {
        emit({
          type: 'support.presence',
          online: Boolean(data.online),
          onlineAgents: typeof data.onlineAgents === 'number' ? data.onlineAgents : 0
        })
        return
      }
      case 'error': {
        emit({
          type: 'error',
          message: typeof data.message === 'string' ? data.message : 'Realtime error'
        })
        return
      }
      // pong and unknown frames carry no consumer value.
      default:
        return
    }
  }

  async function connect() {
    if (closed) return
    const generation = ++connectGeneration

    let token: string
    try {
      token = await getToken()
    } catch {
      // Token renewal itself failed (offline/expired provider) — back off and retry.
      if (generation === connectGeneration) scheduleReconnect()
      return
    }
    if (closed || generation !== connectGeneration) return

    const Ctor =
      webSocketConstructor ??
      (typeof WebSocket !== 'undefined'
        ? (WebSocket as unknown as WebSocketConstructor)
        : undefined)
    if (!Ctor) {
      // Runtime without WebSocket: stay permanently disconnected. Consumers
      // observe connection=false and the controller's polling fallback covers.
      return
    }

    let ws: WebSocketLike
    try {
      ws = new Ctor(buildWidgetWsUrl(apiUrl, token))
    } catch {
      if (!closed && generation === connectGeneration) scheduleReconnect()
      return
    }
    socket = ws

    ws.addEventListener('open', () => {
      if (socket !== ws || closed) return
      attempt = 0
      setConnected(true)
      ws.send(JSON.stringify({ type: 'sync', lastSeq }))
      clearPing()
      pingTimer = scheduler.setInterval(() => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' }))
      }, PING_INTERVAL_MS)
    })

    ws.addEventListener('message', (event: { data?: unknown }) => {
      if (socket !== ws || closed) return
      handleFrame(String(event.data ?? ''))
    })

    ws.addEventListener('close', (event: { code?: number }) => {
      if (socket !== ws || closed) return
      socket = null
      clearPing()
      setConnected(false)
      if (event.code === 1008) {
        // Token rejected — force the session layer to mint a fresh one before
        // the next attempt rather than retrying the same dead token forever.
        onAuthFailure?.()
      }
      scheduleReconnect()
    })

    ws.addEventListener('error', () => {
      // The close event follows errors in practice; nothing to do here.
    })
  }

  // Connect lazily on first subscription so merely constructing a session
  // never opens sockets consumers don't use.
  function ensureStarted() {
    if (socket || closed || connectGeneration > 0) return
    void connect()
  }

  return {
    get connected() {
      return isConnected
    },
    get lastSeq() {
      return lastSeq
    },
    subscribe(listener) {
      listeners.add(listener)
      ensureStarted()
      return () => {
        listeners.delete(listener)
      }
    },
    sendTyping({ conversationId, isTyping }) {
      if (socket?.readyState !== 1) return
      socket.send(JSON.stringify({ type: 'presence.typing', conversationId, isTyping }))
    },
    sendReadReceipt({ conversationId, seqNum }) {
      if (socket?.readyState !== 1) return false
      socket.send(JSON.stringify({ type: 'message.read', conversationId, seqNum }))
      return true
    },
    advanceLastSeq(seq: number) {
      if (seq > lastSeq) lastSeq = seq
    },
    close() {
      closed = true
      connectGeneration += 1
      clearPing()
      clearReconnect()
      const current = socket
      socket = null
      setConnected(false)
      try {
        current?.close()
      } catch {
        // close() must never throw during teardown
      }
    }
  }
}
