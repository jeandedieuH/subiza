import {
  createConversationController,
  type SubizaConversationController
} from './client-conversation'
import { SubizaApiError } from './client-errors'
import {
  createRealtimeConnection,
  type SubizaRealtime,
  type WebSocketConstructor
} from './client-realtime'
import { createDefaultStorage, type SubizaStorageAdapter } from './client-storage'
import { decodeSubizaToken } from './client-token'
import { type ClientTransport, createClientTransport } from './client-transport'
import type {
  SubizaConversationSummary,
  SubizaIdentity,
  SubizaMessage,
  SubizaProactiveTrigger,
  SubizaSendMessageInput,
  SubizaSendMessageResult,
  SubizaSessionInfo
} from './client-types'

/**
 * Stateful end-user session — the single public entry point of the client lane.
 *
 * Owns everything consumers would otherwise reimplement badly:
 * - token acquisition (self-service `/init` or externally-minted `tokenProvider`)
 * - visitor continuity through a pluggable storage adapter (anonymousToken)
 * - proactive renewal scheduled from the token's embedded `exp` at ~90% of TTL
 * - a single renew-and-retry backstop when a request unexpectedly 401s
 * - the realtime connection and conversation controllers hanging off it
 *
 * The same resource methods work identically in both modes because the server
 * mints one HMAC token format for both surfaces.
 */

export interface SubizaSessionOptionsBase {
  apiUrl: string
  storage?: SubizaStorageAdapter
  fetcher?: typeof fetch
  webSocketConstructor?: WebSocketConstructor
}

/** Mode A — self-service visitor session (anonymous or HMAC-identified). */
export interface SubizaSelfServiceOptions extends SubizaSessionOptionsBase {
  workspaceId: string
  identity?: SubizaIdentity
}

/** Mode B — externally-minted token session for bespoke integrations. */
export interface SubizaExternalTokenOptions extends SubizaSessionOptionsBase {
  tokenProvider: () => string | Promise<string>
}

export type SubizaSessionOptions = SubizaSelfServiceOptions | SubizaExternalTokenOptions

function isSelfService(options: SubizaSessionOptions): options is SubizaSelfServiceOptions {
  return 'workspaceId' in options
}

export interface SubizaSession {
  readonly apiUrl: string
  readonly mode: 'self-service' | 'external-token'
  /** Init payload after connect in self-service mode; null in external-token mode. */
  readonly info: SubizaSessionInfo | null
  connect(): Promise<SubizaSessionInfo | null>
  /** Imperatively replace the token (external-token mode escape hatch). */
  updateToken(token: string): void
  readonly conversations: {
    list(): Promise<{ conversations: SubizaConversationSummary[] }>
    create(input: {
      subject?: string
      bodyMarkdown: string
      attachmentIds?: string[]
    }): Promise<SubizaSendMessageResult>
    listMessages(input: { conversationId: string }): Promise<{ messages: SubizaMessage[] }>
  }
  readonly messages: {
    send(input: SubizaSendMessageInput): Promise<SubizaSendMessageResult>
  }
  readonly attachments: {
    upload(input: {
      file: Blob | { uri: string; name: string; type: string }
      filename?: string
    }): Promise<{
      attachment: { id: string; filename: string; mimeType: string; sizeBytes: number; url: string }
    }>
  }
  readonly devices: {
    registerPush(input: {
      platform: 'ios' | 'android' | 'web'
      pushToken: string
      appVersion?: string
      locale?: string
      timezone?: string
    }): Promise<{ registered: boolean }>
  }
  readonly proactive: {
    evaluate(input: {
      pageUrl?: string
      timeOnPageSeconds?: number
      events?: string[]
      attributes?: Record<string, unknown>
    }): Promise<{ trigger: SubizaProactiveTrigger | null }>
  }
  readonly csat: {
    submit(input: {
      token: string
      score: 1 | 2 | 3 | 4 | 5
      comment?: string
    }): Promise<{ rating: { id: string; score: number } }>
  }
  /** Shared realtime connection, created lazily on first access. */
  realtime(): SubizaRealtime
  /**
   * Creates a headless conversation controller. In self-service mode the init
   * payload's messages seed the controller automatically when the conversation
   * matches, avoiding a redundant fetch on the hot path.
   */
  conversation(input?: {
    conversationId?: string | null
    seedMessages?: SubizaMessage[]
  }): SubizaConversationController
  destroy(): void
}

// Renewal scheduling: renew at ~90% of remaining TTL, minimum 60s margin so
// clock skew and renewal latency never cut it close.
function renewalDelayMs(token: string, nowMs = Date.now()): number | null {
  const claims = decodeSubizaToken(token)
  if (!claims) return null
  const remainingMs = claims.exp * 1000 - nowMs
  if (remainingMs <= 0) return 0
  const margin = Math.max(60_000, remainingMs * 0.1)
  // setTimeout overflows past ~24.8 days and fires immediately; long-lived
  // tokens (max TTL 30d) must be capped — renewing slightly early is harmless.
  return Math.max(0, Math.min(remainingMs - margin, 7 * 24 * 60 * 60 * 1000))
}

// Renewal failures retry forever with capped exponential backoff: the token is
// still valid inside its margin, and transient network failure must not strand
// the session once it recovers.
function renewalRetryDelayMs(attempt: number): number {
  return Math.min(5 * 60_000, 5_000 * 2 ** attempt)
}

export function createSubizaSession(options: SubizaSessionOptions): SubizaSession {
  const transport: ClientTransport = createClientTransport({
    apiUrl: options.apiUrl,
    ...(options.fetcher ? { fetcher: options.fetcher } : {})
  })
  const storage = options.storage ?? createDefaultStorage()
  const selfService = isSelfService(options)
  const storageKey = selfService
    ? `subiza:client:v1|${transport.baseUrl}|${options.workspaceId}|anonymous-token`
    : null

  let currentToken: string | null = null
  let sessionInfo: SubizaSessionInfo | null = null
  let acquireInFlight: Promise<SubizaSessionInfo | null> | null = null
  let renewalTimer: ReturnType<typeof setTimeout> | null = null
  let destroyed = false
  let realtimeInstance: SubizaRealtime | null = null
  const controllers = new Set<{ destroy(): void }>()

  function clearRenewalTimer() {
    if (renewalTimer !== null) {
      clearTimeout(renewalTimer)
      renewalTimer = null
    }
  }

  function scheduleRenewal(token: string) {
    clearRenewalTimer()
    if (destroyed) return
    const delay = renewalDelayMs(token)
    if (delay === null) return // non-sw1 token: rely on the reactive 401 path
    renewalTimer = setTimeout(() => {
      renewalTimer = null
      void runRenewal(0)
    }, delay)
  }

  function scheduleRenewalRetry(attempt: number) {
    if (destroyed) return
    clearRenewalTimer()
    renewalTimer = setTimeout(() => {
      renewalTimer = null
      void runRenewal(attempt + 1)
    }, renewalRetryDelayMs(attempt))
  }

  async function runRenewal(attempt: number) {
    try {
      await renewToken()
    } catch {
      scheduleRenewalRetry(attempt)
    }
  }

  async function performInit(): Promise<SubizaSessionInfo> {
    if (!selfService) throw new Error('init is only available in self-service mode')
    let storedAnonymous: string | null = null
    if (storageKey) {
      // Storage read failure must never fail init.
      try {
        storedAnonymous = (await storage.getItem(storageKey)) || null
      } catch {
        storedAnonymous = null
      }
    }
    const body: Record<string, unknown> = {
      workspaceId: options.workspaceId,
      ...(storedAnonymous ? { anonymousToken: storedAnonymous } : {})
    }
    const identity = (options as SubizaSelfServiceOptions).identity
    if (identity?.userId) body.userId = identity.userId
    if (identity?.userHash) body.userHash = identity.userHash
    if (identity?.name) body.name = identity.name
    if (identity?.email) body.email = identity.email
    if (identity?.locale) body.locale = identity.locale
    if (identity?.attributes) body.attributes = identity.attributes

    const data = await transport.requestJson<{
      sessionToken: string
      anonymousToken: string
      contactId: string
      merged: boolean
      conversationId: string | null
      csatUrl?: string | null
      supportOnline?: boolean
      lastSeq: number
      branding: SubizaSessionInfo['branding']
      messages: SubizaMessage[]
    }>({ method: 'POST', path: '/api/v1/widget/init', body })

    if (storageKey && data.anonymousToken) {
      // Persistence failure (full disk, revoked access) must never fail init.
      try {
        await storage.setItem(storageKey, data.anonymousToken)
      } catch {
        // ignore
      }
    }
    currentToken = data.sessionToken
    sessionInfo = {
      contactId: data.contactId,
      conversationId: data.conversationId,
      merged: data.merged,
      csatUrl: data.csatUrl ?? null,
      supportOnline: Boolean(data.supportOnline),
      lastSeq: data.lastSeq,
      branding: data.branding,
      messages: data.messages
    }
    realtimeInstance?.advanceLastSeq(data.lastSeq)
    return sessionInfo
  }

  /** Acquires a fresh token regardless of mode; used by connect, renewal, and the 401 backstop. */
  async function acquireToken(): Promise<SubizaSessionInfo | null> {
    if (selfService) {
      return await performInit()
    }
    const token = await (options as SubizaExternalTokenOptions).tokenProvider()
    if (!token) throw new Error('Subiza tokenProvider returned an empty token')
    currentToken = token
    return null
  }

  /** Single-flight token acquisition shared by connect(), renewToken(), and onAuthFailure. */
  function acquireShared(): Promise<SubizaSessionInfo | null> {
    if (acquireInFlight) return acquireInFlight
    acquireInFlight = (async () => {
      try {
        const info = await acquireToken()
        if (currentToken) scheduleRenewal(currentToken)
        return info
      } finally {
        acquireInFlight = null
      }
    })()
    return acquireInFlight
  }

  /** Deduplicated token renewal — concurrent callers share one in-flight acquisition. */
  async function renewToken(): Promise<void> {
    await acquireShared()
  }

  function isTokenExpired(token: string): boolean {
    const claims = decodeSubizaToken(token)
    return claims !== null && claims.exp * 1000 <= Date.now()
  }

  async function ensureToken(): Promise<string> {
    if (destroyed) throw new Error('Subiza session has been destroyed')
    if (!currentToken) {
      await connect()
    } else if (isTokenExpired(currentToken)) {
      currentToken = null
      await renewToken()
    }
    if (!currentToken) throw new Error('Subiza session has no active token')
    return currentToken
  }

  /** Wraps every authenticated call: exactly one renew-and-retry on unexpected 401. */
  async function authed<T>(fn: (token: string) => Promise<T>): Promise<T> {
    const token = await ensureToken()
    try {
      return await fn(token)
    } catch (error) {
      if (!(error instanceof SubizaApiError) || !error.isUnauthorized) throw error
      await renewToken()
      const retried = await ensureToken()
      return await fn(retried)
    }
  }

  async function connect(): Promise<SubizaSessionInfo | null> {
    if (destroyed) throw new Error('Subiza session has been destroyed')
    return await acquireShared()
  }

  function realtime(): SubizaRealtime {
    if (realtimeInstance) return realtimeInstance
    realtimeInstance = createRealtimeConnection({
      apiUrl: transport.baseUrl,
      getToken: () => ensureToken(),
      initialLastSeq: sessionInfo?.lastSeq ?? 0,
      ...(options.webSocketConstructor
        ? { webSocketConstructor: options.webSocketConstructor }
        : {}),
      onAuthFailure: () => {
        // The server actively rejected our token — force-expire it so the next
        // reconnect attempt mints a fresh one instead of looping on the dead one.
        currentToken = null
        void renewToken().catch(() => undefined)
      }
    })
    return realtimeInstance
  }

  const session: SubizaSession = {
    apiUrl: transport.baseUrl,
    mode: selfService ? 'self-service' : 'external-token',
    get info() {
      return sessionInfo
    },
    connect,
    updateToken(token: string) {
      currentToken = token
      scheduleRenewal(token)
    },
    conversations: {
      list: () =>
        authed((token) =>
          transport.requestJson<{ conversations: SubizaConversationSummary[] }>({
            path: '/api/v1/client/conversations',
            token
          })
        ),
      create: (input) =>
        authed((token) =>
          transport.requestJson<SubizaSendMessageResult>({
            method: 'POST',
            path: '/api/v1/client/conversations',
            body: input,
            token
          })
        ),
      listMessages: ({ conversationId }) =>
        authed((token) =>
          transport.requestJson<{ messages: SubizaMessage[] }>({
            path: `/api/v1/client/conversations/${encodeURIComponent(conversationId)}/messages`,
            token
          })
        )
    },
    messages: {
      send: (input) =>
        authed((token) =>
          transport.requestJson<SubizaSendMessageResult>({
            method: 'POST',
            path: '/api/v1/widget/messages',
            body: input,
            token
          })
        )
    },
    attachments: {
      upload: async ({ file, filename }) =>
        authed((token) => {
          const form = new FormData()
          if (typeof Blob !== 'undefined' && file instanceof Blob) {
            const resolvedName =
              filename ??
              (typeof File !== 'undefined' && file instanceof File && file.name
                ? file.name
                : 'attachment')
            form.append('file', file, resolvedName)
          } else {
            // React Native's FormData accepts this object shape for Expo picker files.
            form.append('file', file as never)
          }
          return transport.requestForm({
            path: '/api/v1/widget/attachments',
            form,
            token
          })
        })
    },
    devices: {
      registerPush: (input) =>
        authed((token) =>
          transport.requestJson<{ registered: boolean }>({
            method: 'POST',
            path: '/api/v1/widget/mobile/devices',
            body: input,
            token
          })
        )
    },
    proactive: {
      evaluate: (input) =>
        authed((token) =>
          transport.requestJson<{ trigger: SubizaProactiveTrigger | null }>({
            method: 'POST',
            path: '/api/v1/widget/proactive/evaluate',
            body: {
              pageUrl: input.pageUrl,
              timeOnPageSeconds: input.timeOnPageSeconds ?? 0,
              events: input.events ?? [],
              attributes: input.attributes ?? {}
            },
            token
          })
        )
    },
    csat: {
      // CSAT authenticates through the link token in the body — no bearer token.
      submit: (input) =>
        transport.requestJson<{ rating: { id: string; score: number } }>({
          method: 'POST',
          path: '/api/v1/csat',
          body: input
        })
    },
    realtime,
    conversation(input) {
      // Pass-through semantics: omitted conversationId = follow the session's
      // current conversation (bound lazily, even before connect); explicit null
      // pins "no conversation yet"; a string pins that conversation.
      const pinned = input !== undefined && 'conversationId' in input
      return createConversationController({
        session,
        ...(pinned ? { conversationId: input.conversationId } : {}),
        ...(input?.seedMessages ? { seedMessages: input.seedMessages } : {})
      })
    },
    destroy() {
      destroyed = true
      clearRenewalTimer()
      realtimeInstance?.close()
      realtimeInstance = null
      for (const controller of controllers) controller.destroy()
      controllers.clear()
    }
  }

  // Hidden registration slot so conversation controllers cascade into session
  // teardown. Returns the unregister function; defined outside the public
  // interface type on purpose.
  ;(
    session as unknown as { __trackController: (c: { destroy(): void }) => () => void }
  ).__trackController = (controller) => {
    controllers.add(controller)
    return () => {
      controllers.delete(controller)
    }
  }

  return session
}

/**
 * Internal wiring hook used by the conversation controller factory. The session
 * object carries a non-enumerable registration slot so session teardown cascades
 * into every controller created from it. Not part of the public type surface.
 */
export function trackController(
  session: SubizaSession,
  controller: { destroy(): void }
): () => void {
  const register = (
    session as unknown as {
      __trackController?: (c: { destroy(): void }) => () => void
    }
  ).__trackController
  return register?.(controller) ?? (() => undefined)
}
