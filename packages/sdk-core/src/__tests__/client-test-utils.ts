import type { WebSocketLike } from '../client-realtime'
import type { SubizaMessage } from '../client-types'

/** Shared test harness: scriptable fetch, fake WebSocket, and sw1 token minting. */

export interface FetchCall {
  url: string
  method: string
  authorization: string | null
  json: unknown
  headers: Headers
}

export interface FakeFetch {
  fetcher: typeof fetch
  calls: FetchCall[]
}

/** Creates a fetch implementation that records calls and delegates responses to the handler. */
export function createFakeFetch(
  handler: (call: FetchCall) => Response | Promise<Response>
): FakeFetch {
  const calls: FetchCall[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    let json: unknown = null
    if (typeof init?.body === 'string') {
      try {
        json = JSON.parse(init.body)
      } catch {
        json = null
      }
    }
    const call: FetchCall = {
      url: String(input),
      method: (init?.method ?? 'GET').toUpperCase(),
      authorization: headers.get('authorization'),
      json,
      headers
    }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { fetcher, calls }
}

/** Unwraps a possibly-absent value in assertions, failing loudly when missing. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value == null) throw new Error(`expected ${what} to be present`)
  return value
}

/** Extracts the JSON body of a recorded fetch call, failing loudly when absent. */
export function jsonOf(call: FetchCall | undefined): Record<string, unknown> {
  if (!call) throw new Error('expected a matching fetch call, but none was recorded')
  if (call.json == null || typeof call.json !== 'object')
    throw new Error(`expected a JSON body on ${call.method} ${call.url}`)
  return call.json as Record<string, unknown>
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

/** Mints an unsigned-shape-valid sw1 token — tests never verify the signature. */
export function makeToken({
  workspaceId = 'ws-test',
  contactId = 'contact-1',
  expiresInSeconds = 3600,
  anonymousToken
}: {
  workspaceId?: string
  contactId?: string
  expiresInSeconds?: number
  anonymousToken?: string
} = {}): string {
  const claims = {
    workspaceId,
    contactId,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    ...(anonymousToken ? { anonymousToken } : {})
  }
  const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  return `sw1.${body}.fakesig`
}

let messageCounter = 0
export function makeMessage(overrides: Partial<SubizaMessage> = {}): SubizaMessage {
  messageCounter += 1
  return {
    id: `msg-${messageCounter}`,
    conversationId: 'conv-1',
    seqNum: messageCounter,
    actorType: 'contact',
    actorName: null,
    eventType: 'message',
    bodyMarkdown: 'hello',
    attachments: [],
    createdAt: new Date().toISOString(),
    ...overrides
  }
}

/** WebSocket fake: instances are captured for the test to drive manually. */
export class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = []

  static reset() {
    FakeWebSocket.instances = []
  }

  static latest(): FakeWebSocket {
    const instance = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]
    if (!instance) throw new Error('No FakeWebSocket instance created')
    return instance
  }

  readonly url: string
  readyState = 0
  sent: string[] = []
  closeCalls: Array<{ code?: number | undefined; reason?: string | undefined }> = []
  private listeners = new Map<string, Set<(event: never) => void>>()

  constructor(url: string) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, listener: (event: never) => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: (event: never) => void) {
    this.listeners.get(type)?.delete(listener)
  }

  send(data: string) {
    this.sent.push(data)
  }

  close(code?: number, reason?: string) {
    this.closeCalls.push({ code, reason })
    this.readyState = 3
  }

  // --- simulation helpers ---
  simulateOpen() {
    this.readyState = 1
    for (const listener of this.listeners.get('open') ?? []) listener({} as never)
  }

  simulateMessage(data: unknown) {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data: JSON.stringify(data) } as never)
    }
  }

  simulateClose(code = 1006) {
    this.readyState = 3
    for (const listener of this.listeners.get('close') ?? []) listener({ code } as never)
  }

  sentJson(): unknown[] {
    return this.sent.map((frame) => JSON.parse(frame))
  }
}

/** Deterministic timer scheduler for realtime reconnect tests. */
export function createFakeScheduler() {
  const timeouts: Array<{ fn: () => void; ms: number; id: number }> = []
  const intervals: Array<{ fn: () => void; ms: number; id: number }> = []
  let nextId = 1
  return {
    timeouts,
    intervals,
    scheduler: {
      setTimeout: (fn: () => void, ms: number) => {
        const id = nextId++
        timeouts.push({ fn, ms, id })
        return id
      },
      clearTimeout: (id: unknown) => {
        const index = timeouts.findIndex((t) => t.id === id)
        if (index >= 0) timeouts.splice(index, 1)
      },
      setInterval: (fn: () => void, ms: number) => {
        const id = nextId++
        intervals.push({ fn, ms, id })
        return id
      },
      clearInterval: (id: unknown) => {
        const index = intervals.findIndex((t) => t.id === id)
        if (index >= 0) intervals.splice(index, 1)
      }
    },
    /** Runs and removes the first pending timeout. */
    runNextTimeout() {
      const next = timeouts.shift()
      if (!next) throw new Error('No pending timeout')
      next.fn()
    }
  }
}

export function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
