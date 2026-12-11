import { afterEach, describe, expect, it } from 'bun:test'
import {
  createRealtimeConnection,
  type SubizaRealtimeEvent,
  type WebSocketConstructor
} from '../client-realtime'
import {
  createFakeScheduler,
  FakeWebSocket,
  flushMicrotasks,
  makeMessage,
  makeToken
} from './client-test-utils'

afterEach(() => {
  FakeWebSocket.reset()
})

function setup({
  token = makeToken(),
  initialLastSeq = 0,
  onAuthFailure
}: {
  token?: string
  initialLastSeq?: number
  onAuthFailure?: () => void
} = {}) {
  const fakeScheduler = createFakeScheduler()
  const events: SubizaRealtimeEvent[] = []
  const realtime = createRealtimeConnection({
    apiUrl: 'https://api.test',
    getToken: async () => token,
    initialLastSeq,
    webSocketConstructor: FakeWebSocket as unknown as WebSocketConstructor,
    ...(onAuthFailure ? { onAuthFailure } : {}),
    scheduler: fakeScheduler.scheduler
  })
  return { realtime, events, fakeScheduler, token }
}

describe('createRealtimeConnection', () => {
  it('connects lazily on first subscribe with a ws url derived from apiUrl', async () => {
    const { realtime } = setup()
    expect(FakeWebSocket.instances).toHaveLength(0)
    const unsubscribe = realtime.subscribe(() => undefined)
    await flushMicrotasks()
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(FakeWebSocket.latest().url.startsWith('wss://api.test/ws/widget?token=')).toBe(true)
    unsubscribe()
    realtime.close()
  })

  it('sends initial sync with lastSeq on open and emits connection events', async () => {
    const { realtime, fakeScheduler } = setup({ initialLastSeq: 7 })
    const events: SubizaRealtimeEvent[] = []
    realtime.subscribe((event) => events.push(event))
    await flushMicrotasks()
    FakeWebSocket.latest().simulateOpen()
    const sent = FakeWebSocket.latest().sentJson() as Array<{ type: string; lastSeq?: number }>
    expect(sent[0]).toEqual({ type: 'sync', lastSeq: 7 })
    expect(events.some((e) => e.type === 'connection' && e.connected)).toBe(true)
    // Ping keepalive scheduled
    expect(fakeScheduler.intervals.length).toBeGreaterThan(0)
    realtime.close()
  })

  it('parses message.created frames and advances the lastSeq cursor', async () => {
    const { realtime } = setup({ initialLastSeq: 3 })
    const events: SubizaRealtimeEvent[] = []
    realtime.subscribe((event) => events.push(event))
    await flushMicrotasks()
    const ws = FakeWebSocket.latest()
    ws.simulateOpen()
    ws.simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-10', seqNum: 10 })
    })
    const created = events.find((e) => e.type === 'message.created')
    expect(created?.type).toBe('message.created')
    expect(realtime.lastSeq).toBe(10)
    realtime.close()
  })

  it('emits sync.batch with events and updated cursor', async () => {
    const { realtime } = setup()
    const events: SubizaRealtimeEvent[] = []
    realtime.subscribe((event) => events.push(event))
    await flushMicrotasks()
    const ws = FakeWebSocket.latest()
    ws.simulateOpen()
    ws.simulateMessage({
      type: 'sync.batch',
      events: [makeMessage({ id: 'm-1', seqNum: 4 })],
      lastSeq: 4
    })
    const batch = events.find((e) => e.type === 'sync.batch')
    expect(batch?.type).toBe('sync.batch')
    if (batch?.type === 'sync.batch') {
      expect(batch.events).toHaveLength(1)
      expect(batch.lastSeq).toBe(4)
    }
    expect(realtime.lastSeq).toBe(4)
    realtime.close()
  })

  it('emits typing, message.read, support.presence and error frames', async () => {
    const { realtime } = setup()
    const events: SubizaRealtimeEvent[] = []
    realtime.subscribe((event) => events.push(event))
    await flushMicrotasks()
    const ws = FakeWebSocket.latest()
    ws.simulateOpen()
    ws.simulateMessage({
      type: 'presence.typing',
      conversationId: 'conv-1',
      typers: [{ userId: 'u-1', name: 'Agent A', actorType: 'agent' }]
    })
    ws.simulateMessage({
      type: 'message.read',
      conversationId: 'conv-1',
      seqNum: 8,
      readerType: 'agent',
      readAt: '2025-01-01T00:00:00Z'
    })
    ws.simulateMessage({ type: 'presence.support', online: true, onlineAgents: 2 })
    ws.simulateMessage({ type: 'error', message: 'Invalid WebSocket message' })

    const typing = events.find((e) => e.type === 'typing')
    expect(typing?.type).toBe('typing')
    if (typing?.type === 'typing') expect(typing.typers[0]?.name).toBe('Agent A')

    const read = events.find((e) => e.type === 'message.read')
    expect(read?.type).toBe('message.read')
    if (read?.type === 'message.read') expect(read.seqNum).toBe(8)

    const support = events.find((e) => e.type === 'support.presence')
    expect(support?.type).toBe('support.presence')
    if (support?.type === 'support.presence') expect(support.onlineAgents).toBe(2)

    expect(events.some((e) => e.type === 'error')).toBe(true)
    realtime.close()
  })

  it('ignores malformed frames without breaking', async () => {
    const { realtime } = setup()
    const events: SubizaRealtimeEvent[] = []
    realtime.subscribe((event) => events.push(event))
    await flushMicrotasks()
    const ws = FakeWebSocket.latest()
    ws.simulateOpen()
    // Raw non-JSON garbage through a direct listener invocation
    for (const listener of (
      ws as unknown as { listeners: Map<string, Set<(e: never) => void>> }
    ).listeners?.get?.('message') ?? []) {
      listener({ data: 'not-json{{' } as never)
    }
    ws.simulateMessage({ type: 'pong', timestamp: 1 })
    expect(events.filter((e) => e.type === 'error')).toHaveLength(0)
    realtime.close()
  })

  it('sends typing and read receipt frames only while open', async () => {
    const { realtime } = setup()
    realtime.subscribe(() => undefined)
    await flushMicrotasks()
    const ws = FakeWebSocket.latest()
    // Not open yet — frames dropped silently
    realtime.sendTyping({ conversationId: 'conv-1', isTyping: true })
    expect(ws.sent.filter((f) => f.includes('presence.typing'))).toHaveLength(0)
    ws.simulateOpen()
    ws.sent.length = 0
    realtime.sendTyping({ conversationId: 'conv-1', isTyping: true })
    realtime.sendReadReceipt({ conversationId: 'conv-1', seqNum: 12 })
    const sent = ws.sentJson() as Array<Record<string, unknown>>
    expect(sent).toContainEqual({
      type: 'presence.typing',
      conversationId: 'conv-1',
      isTyping: true
    })
    expect(sent).toContainEqual({ type: 'message.read', conversationId: 'conv-1', seqNum: 12 })
    realtime.close()
  })

  it('reconnects with backoff after unexpected close', async () => {
    const { realtime, fakeScheduler } = setup()
    realtime.subscribe(() => undefined)
    await flushMicrotasks()
    FakeWebSocket.latest().simulateOpen()
    FakeWebSocket.latest().simulateClose(1006)
    // A reconnect timeout is pending; run it and expect a new socket
    expect(fakeScheduler.timeouts.length).toBe(1)
    fakeScheduler.runNextTimeout()
    await flushMicrotasks()
    expect(FakeWebSocket.instances.length).toBe(2)
    realtime.close()
  })

  it('invokes onAuthFailure when the server rejects the token (close 1008)', async () => {
    let authFailures = 0
    const { realtime } = setup({ onAuthFailure: () => authFailures++ })
    realtime.subscribe(() => undefined)
    await flushMicrotasks()
    FakeWebSocket.latest().simulateOpen()
    FakeWebSocket.latest().simulateClose(1008)
    expect(authFailures).toBe(1)
    realtime.close()
  })

  it('does not reconnect after close()', async () => {
    const { realtime, fakeScheduler } = setup()
    realtime.subscribe(() => undefined)
    await flushMicrotasks()
    FakeWebSocket.latest().simulateOpen()
    realtime.close()
    expect(fakeScheduler.timeouts).toHaveLength(0)
    const count = FakeWebSocket.instances.length
    FakeWebSocket.latest().simulateClose(1006)
    expect(FakeWebSocket.instances.length).toBe(count)
  })

  it('retries when token acquisition fails', async () => {
    const fakeScheduler = createFakeScheduler()
    let attempts = 0
    const realtime = createRealtimeConnection({
      apiUrl: 'https://api.test',
      getToken: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('offline')
        return makeToken()
      },
      webSocketConstructor: FakeWebSocket as unknown as WebSocketConstructor,
      scheduler: fakeScheduler.scheduler
    })
    realtime.subscribe(() => undefined)
    await flushMicrotasks()
    expect(FakeWebSocket.instances).toHaveLength(0)
    expect(fakeScheduler.timeouts.length).toBe(1)
    fakeScheduler.runNextTimeout()
    await flushMicrotasks()
    expect(FakeWebSocket.instances.length).toBe(1)
    realtime.close()
  })
})
