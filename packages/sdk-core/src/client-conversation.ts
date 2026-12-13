import type { SubizaSession } from './client-session'
import type { SubizaMessage, SubizaTypingActor } from './client-types'

/**
 * Headless conversation controller — the framework-agnostic chat state machine.
 *
 * Owns everything a chat UI would otherwise hand-roll: initial REST load,
 * realtime merge with dedupe and seq ordering, optimistic sends with failure
 * marking, typing-indicator state with safety expiry, outbound typing throttling
 * (3s idle), read receipts in both directions, and the polling fallback when
 * the socket is disconnected.
 *
 * Consumption is a tiny store pattern — `getState()` + `subscribe()` — so React,
 * Vue, Svelte, RN, or zustand can each bind it in a few lines.
 */

/** A wire message plus client-local delivery state for optimistic sends. */
export interface SubizaControllerMessage extends SubizaMessage {
  /** Present only on local echoes not yet confirmed by the server. */
  localState?: 'pending' | 'failed'
  /** Stable local id for pending/failed echoes (never collides with server ids). */
  localId?: string
}

export interface SubizaConversationState {
  conversationId: string | null
  messages: SubizaControllerMessage[]
  /** idle → loading → ready; error when the initial load or refresh failed. */
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  sending: boolean
  /** Agents currently typing, snapshot semantics with client-side safety expiry. */
  typingActors: SubizaTypingActor[]
  /** Whether the realtime socket is connected; polling fallback covers gaps. */
  connected: boolean
  supportOnline: boolean
}

export interface SubizaConversationController {
  getState(): SubizaConversationState
  subscribe(listener: (state: SubizaConversationState) => void): () => void
  /** Optimistically appends the message, then confirms or marks it failed. */
  send(input: {
    bodyMarkdown: string
    attachmentIds?: string[]
    replyToEventId?: string
  }): Promise<void>
  /** Remove a failed local echo, e.g. when the user discards it. */
  discardLocal(localId: string): void
  /** Re-sends a failed local echo. */
  retryLocal(localId: string): Promise<void>
  /**
   * Typing notification with protocol-correct timing baked in: calling with
   * `true` sends immediately (edge-triggered) and arms a 3s idle timer that
   * sends `false` — matching the reference widget behavior.
   */
  setTyping(isTyping: boolean): void
  /**
   * Sends a read receipt for the newest support message if one is due.
   * UIs call this when the conversation becomes visible and when new support
   * messages arrive while visible. Deduped internally.
   */
  markRead(): void
  /** Force a REST refresh of the message list. */
  refresh(): Promise<void>
  destroy(): void
}

const TYPING_IDLE_MS = 3_000
const TYPING_ACTOR_EXPIRY_MS = 7_000
const POLL_INTERVAL_MS = 5_000

function mergeMessages(
  existing: SubizaControllerMessage[],
  incoming: SubizaMessage[]
): SubizaControllerMessage[] {
  if (incoming.length === 0) return existing
  const indexById = new Map<string, number>()
  for (let i = 0; i < existing.length; i += 1) {
    const item = existing[i]
    if (item) indexById.set(item.id, i)
  }
  const next = [...existing]
  let changed = false
  let added = false
  for (const message of incoming) {
    const existingIndex = indexById.get(message.id)
    if (existingIndex === undefined) {
      indexById.set(message.id, next.length)
      next.push(message)
      changed = true
      added = true
    } else {
      const current = next[existingIndex]
      if (
        current &&
        !current.localState &&
        (current.deliveryStatus !== message.deliveryStatus ||
          current.deliveredAt !== message.deliveredAt ||
          current.readAt !== message.readAt)
      ) {
        next[existingIndex] = {
          ...current,
          deliveryStatus: message.deliveryStatus ?? null,
          deliveredAt: message.deliveredAt ?? null,
          readAt: message.readAt ?? null
        }
        changed = true
      }
    }
  }
  if (!changed) return existing
  if (!added) return next
  // Local echoes have seqNum 0 semantics for sorting: keep them at the end by
  // falling back to insertion order via createdAt comparison on tie.
  return next.sort((a, b) => {
    if (a.localState && !b.localState) return 1
    if (!a.localState && b.localState) return -1
    return a.seqNum - b.seqNum
  })
}

export function createConversationController({
  session,
  conversationId: initialConversationId,
  seedMessages,
  pollIntervalMs = POLL_INTERVAL_MS
}: {
  session: SubizaSession
  /**
   * Pinning semantics:
   * - `undefined` (omitted): follow mode — binds the session's current conversation
   *   once connect() completes, including its init-payload seed. This is the
   *   right choice for single-conversation inboxes.
   * - `string`: pinned to that conversation.
   * - `null`: pinned to "no conversation yet" — the first send creates one.
   */
  conversationId?: string | null
  /** Pre-loaded messages skip a redundant fetch in pinned mode. */
  seedMessages?: SubizaMessage[]
  pollIntervalMs?: number
}): SubizaConversationController {
  const followSession = initialConversationId === undefined
  const pinnedNull = initialConversationId === null
  const realtime = session.realtime()
  // Follow mode resolves eagerly when the session is already connected, and
  // lazily (below) when the controller is created before connect() finishes.
  const infoAtCreation = followSession ? session.info : null
  const initialSeed =
    seedMessages ?? (infoAtCreation?.conversationId ? infoAtCreation.messages : undefined)
  let state: SubizaConversationState = {
    conversationId: followSession
      ? (infoAtCreation?.conversationId ?? null)
      : initialConversationId,
    messages: initialSeed ? mergeMessages([], initialSeed) : [],
    status: 'idle',
    error: null,
    sending: false,
    typingActors: [],
    connected: realtime.connected,
    supportOnline: session.info?.supportOnline ?? false
  }
  const listeners = new Set<(state: SubizaConversationState) => void>()
  let destroyed = false
  let typingIdleTimer: ReturnType<typeof setTimeout> | null = null
  let typingExpiryTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let isTypingSent = false
  let lastReadSeqSent = 0
  let localCounter = 0

  function emit() {
    for (const listener of listeners) {
      try {
        listener(state)
      } catch {
        // consumer-side errors must not break the controller
      }
    }
  }

  function patch(partial: Partial<SubizaConversationState>) {
    state = { ...state, ...partial }
    syncPolling()
    emit()
  }

  // Original send inputs are kept per echo so retries reproduce attachments
  // and reply context exactly instead of degrading to text-only.
  const pendingInputs = new Map<
    string,
    { bodyMarkdown: string; attachmentIds?: string[]; replyToEventId?: string }
  >()

  async function refresh(): Promise<void> {
    const conversationId = state.conversationId
    if (!conversationId || destroyed) return
    try {
      const result = await session.conversations.listMessages({ conversationId })
      if (destroyed) return
      const maxSeq = result.messages.reduce((max, message) => Math.max(max, message.seqNum), 0)
      if (maxSeq > 0) realtime.advanceLastSeq(maxSeq)
      // Union semantics, not replacement: realtime may have delivered messages
      // newer than this REST snapshot, and union-by-id never loses them. (End
      // users can't delete messages, so nothing needs removing.)
      patch({
        messages: mergeMessages(state.messages, result.messages),
        status: 'ready',
        error: null
      })
    } catch (error) {
      if (destroyed) return
      patch({
        status: state.status === 'idle' || state.status === 'loading' ? 'error' : state.status,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  function handleAgentRead(seqNum: number, readAt: string) {
    // Agents read up to seqNum: mark our own (contact) messages accordingly.
    const next = state.messages.map((message) =>
      message.actorType === 'contact' && !message.localState && message.seqNum <= seqNum
        ? { ...message, deliveryStatus: 'read' as const, readAt }
        : message
    )
    patch({ messages: next })
  }

  function clearTypingActors() {
    if (typingExpiryTimer !== null) {
      clearTimeout(typingExpiryTimer)
      typingExpiryTimer = null
    }
    if (state.typingActors.length > 0) patch({ typingActors: [] })
  }

  // Live frames drive every incremental state transition; REST is only for
  // initial load and gap recovery.
  const unsubscribeRealtime = realtime.subscribe((event) => {
    if (destroyed) return
    const conversationId = state.conversationId
    switch (event.type) {
      case 'connection': {
        patch({ connected: event.connected })
        return
      }
      case 'message.created': {
        const message = event.message
        if (conversationId ? message.conversationId !== conversationId : pinnedNull) return
        const patchInput: Partial<SubizaConversationState> = {
          messages: mergeMessages(state.messages, [message])
        }
        if (!conversationId) patchInput.conversationId = message.conversationId
        patch(patchInput)
        // An agent message means they stopped typing; contact messages don't echo.
        if (message.actorType === 'agent' || message.actorType === 'ai_agent') {
          clearTypingActors()
        }
        return
      }
      case 'sync.batch': {
        if (pinnedNull && !conversationId) return
        const scoped = conversationId
          ? event.events.filter((item) => item.conversationId === conversationId)
          : event.events
        if (scoped.length === 0) return
        patch({ messages: mergeMessages(state.messages, scoped) })
        return
      }
      case 'sync.required': {
        void refresh()
        return
      }
      case 'typing': {
        if (conversationId ? event.conversationId !== conversationId : pinnedNull) return
        const agents = event.typers.filter((t) => t.actorType === 'agent')
        patch({ typingActors: agents })
        // Server-side typing TTL is ~6s; the safety timer covers lost frames.
        if (typingExpiryTimer !== null) clearTimeout(typingExpiryTimer)
        typingExpiryTimer = setTimeout(() => {
          typingExpiryTimer = null
          patch({ typingActors: [] })
        }, TYPING_ACTOR_EXPIRY_MS)
        return
      }
      case 'message.read': {
        if (event.readerType !== 'agent') return
        if (conversationId ? event.conversationId !== conversationId : pinnedNull) return
        handleAgentRead(event.seqNum, event.readAt)
        return
      }
      case 'support.presence': {
        patch({ supportOnline: event.online })
        if (!event.online) clearTypingActors()
        return
      }
      default:
        return
    }
  })

  // Polling fallback: active only while the socket reports disconnected.
  function syncPolling() {
    const shouldPoll = !state.connected && state.conversationId !== null && !destroyed
    if (shouldPoll && pollTimer === null) {
      pollTimer = setInterval(() => {
        void refresh()
      }, pollIntervalMs)
    } else if (!shouldPoll && pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }
  // Re-evaluate polling on every connectivity-relevant state change.
  const unsubscribePollingWatch = subscribeInternal((s) => s.connected, syncPolling)
  function subscribeInternal(
    select: (s: SubizaConversationState) => unknown,
    callback: () => void
  ): () => void {
    let previous = select(state)
    const listener = (s: SubizaConversationState) => {
      const next = select(s)
      if (next !== previous) {
        previous = next
        callback()
      }
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  // Initial load: seeds skip the fetch; without a conversation there is nothing to load.
  function initializeLoaded() {
    if (state.messages.length > 0) {
      patch({ status: 'ready', error: null })
    } else if (state.conversationId) {
      patch({ status: 'loading' })
      void refresh()
    } else {
      patch({ status: 'ready' })
    }
  }

  if (followSession && !infoAtCreation) {
    // Created before connect() finished: wait for the session, then bind its
    // conversation and seed atomically. Consumers never have to care about
    // construction ordering. connect() is deduplicated inside the session.
    state = { ...state, status: 'loading' }
    session
      .connect()
      .then((info) => {
        if (destroyed) return
        if (info) {
          patch({
            conversationId: info.conversationId,
            // Union, not replacement: live frames may already have delivered
            // messages while the bind was in flight.
            messages: info.conversationId
              ? mergeMessages(state.messages, info.messages)
              : state.messages,
            supportOnline: info.supportOnline
          })
        }
        initializeLoaded()
      })
      .catch((error) => {
        if (destroyed) return
        patch({
          status: 'error',
          error: error instanceof Error ? error.message : String(error)
        })
      })
  } else {
    initializeLoaded()
  }
  syncPolling()

  // Sends are serialized: before the first conversation exists, two concurrent
  // sends would otherwise both POST without a conversationId and create two
  // separate conversations. The chain also makes retries strictly ordered.
  let sendChain: Promise<void> = Promise.resolve()
  function enqueueSend(localId: string): Promise<void> {
    sendChain = sendChain.then(() => performSend(localId))
    return sendChain
  }

  async function performSend(localId: string): Promise<void> {
    const input = pendingInputs.get(localId)
    if (!input) {
      const stillPending = state.messages.some((m) => m.localState === 'pending')
      if (state.sending !== stillPending) patch({ sending: stillPending })
      return
    }
    try {
      const result = await session.messages.send({
        ...(state.conversationId ? { conversationId: state.conversationId } : {}),
        bodyMarkdown: input.bodyMarkdown,
        ...(input.attachmentIds && input.attachmentIds.length > 0
          ? { attachmentIds: input.attachmentIds }
          : {}),
        ...(input.replyToEventId ? { replyToEventId: input.replyToEventId } : {})
      })
      if (destroyed) return
      // Replace the local echo with the server-confirmed message.
      pendingInputs.delete(localId)
      const withoutEcho = state.messages.filter((m) => m.localId !== localId)
      const nextMessages = mergeMessages(withoutEcho, [result.message])
      patch({
        messages: nextMessages,
        conversationId: result.conversationId,
        sending: nextMessages.some((m) => m.localState === 'pending')
      })
    } catch (error) {
      if (destroyed) return
      const nextMessages = state.messages.map((m) =>
        m.localId === localId ? { ...m, localState: 'failed' as const } : m
      )
      patch({
        messages: nextMessages,
        sending: nextMessages.some((m) => m.localState === 'pending'),
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  const controller: SubizaConversationController = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      listener(state)
      return () => {
        listeners.delete(listener)
      }
    },
    async send({ bodyMarkdown, attachmentIds, replyToEventId }) {
      if (destroyed) return
      const trimmed = bodyMarkdown.trim()
      if (!trimmed && (!attachmentIds || attachmentIds.length === 0)) return
      localCounter += 1
      const localId = `local-${Date.now()}-${localCounter}`
      const echo: SubizaControllerMessage = {
        id: localId,
        localId,
        localState: 'pending',
        conversationId: state.conversationId ?? '',
        seqNum: Number.MAX_SAFE_INTEGER,
        actorType: 'contact',
        actorName: null,
        eventType: 'message',
        bodyMarkdown: trimmed || '(attachment)',
        attachments: [],
        createdAt: new Date().toISOString()
      }
      patch({
        messages: [...state.messages, echo],
        sending: true,
        error: null
      })
      pendingInputs.set(localId, {
        bodyMarkdown: trimmed,
        ...(attachmentIds && attachmentIds.length > 0 ? { attachmentIds } : {}),
        ...(replyToEventId ? { replyToEventId } : {})
      })
      // A completed send implies the user stopped typing.
      controller.setTyping(false)
      await enqueueSend(localId)
    },
    discardLocal(localId) {
      pendingInputs.delete(localId)
      const nextMessages = state.messages.filter((m) => m.localId !== localId)
      patch({
        messages: nextMessages,
        sending: nextMessages.some((m) => m.localState === 'pending')
      })
    },
    async retryLocal(localId) {
      const echo = state.messages.find((m) => m.localId === localId && m.localState === 'failed')
      if (!echo) return
      patch({
        messages: state.messages.map((m) =>
          m.localId === localId ? { ...m, localState: 'pending' as const } : m
        ),
        sending: true,
        error: null
      })
      await enqueueSend(localId)
    },
    setTyping(isTyping) {
      const conversationId = state.conversationId
      if (!conversationId || destroyed) return
      if (typingIdleTimer !== null) {
        clearTimeout(typingIdleTimer)
        typingIdleTimer = null
      }
      if (isTyping) {
        if (!isTypingSent) {
          isTypingSent = true
          session.realtime().sendTyping({ conversationId, isTyping: true })
        }
        // Reference behavior: silence for 3s means "stopped typing".
        typingIdleTimer = setTimeout(() => {
          typingIdleTimer = null
          isTypingSent = false
          session.realtime().sendTyping({ conversationId, isTyping: false })
        }, TYPING_IDLE_MS)
      } else if (isTypingSent) {
        isTypingSent = false
        session.realtime().sendTyping({ conversationId, isTyping: false })
      }
    },
    markRead() {
      const conversationId = state.conversationId
      if (!conversationId || destroyed) return
      // Read position is defined by the newest support-authored message.
      const maxSupportSeq = state.messages.reduce(
        (max, message) =>
          !message.localState && message.actorType !== 'contact'
            ? Math.max(max, message.seqNum)
            : max,
        0
      )
      if (maxSupportSeq <= 0 || maxSupportSeq <= lastReadSeqSent) return
      if (realtime.sendReadReceipt({ conversationId, seqNum: maxSupportSeq })) {
        lastReadSeqSent = maxSupportSeq
      }
    },
    refresh,
    destroy() {
      if (destroyed) return
      destroyed = true
      if (typingIdleTimer !== null) clearTimeout(typingIdleTimer)
      if (typingExpiryTimer !== null) clearTimeout(typingExpiryTimer)
      if (pollTimer !== null) clearInterval(pollTimer)
      unsubscribeRealtime()
      unsubscribePollingWatch()
      listeners.clear()
      untrack()
    }
  }

  // Register for session-teardown cascading without a runtime import of
  // session.ts (keeps the dependency graph acyclic).
  const untrack =
    (
      session as unknown as { __trackController?: (c: { destroy(): void }) => () => void }
    ).__trackController?.(controller) ?? (() => undefined)

  return controller
}
