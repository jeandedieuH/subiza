import { afterEach, describe, expect, it } from 'bun:test'
import type { WebSocketConstructor } from '../client-realtime'
import { createSubizaSession, type SubizaSession } from '../client-session'
import { createMemoryStorage } from '../client-storage'
import type { SubizaMessage } from '../client-types'
import {
  createFakeFetch,
  type FakeFetch,
  FakeWebSocket,
  flushMicrotasks,
  jsonOf,
  jsonResponse,
  makeMessage,
  makeToken,
  must
} from './client-test-utils'

afterEach(() => {
  FakeWebSocket.reset()
})

interface HarnessOptions {
  messages?: SubizaMessage[]
  conversationId?: string | null
  sendResponder?: (call: { json: unknown }) => Response
}

/** Wires a self-service session to scripted fetch + fake websockets. */
function createHarness({
  messages = [],
  conversationId = 'conv-1',
  sendResponder
}: HarnessOptions = {}) {
  const token = makeToken()
  const fake: FakeFetch = createFakeFetch((call) => {
    if (call.url.endsWith('/api/v1/widget/init')) {
      return jsonResponse({
        sessionToken: token,
        anonymousToken: 'anon-12345678',
        contactId: 'contact-1',
        merged: false,
        conversationId,
        csatUrl: null,
        supportOnline: true,
        lastSeq: messages.reduce((max, m) => Math.max(max, m.seqNum), 0),
        branding: { workspaceName: 'Acme', brandColor: '#000', defaultLocale: 'en' },
        messages
      })
    }
    if (call.url.includes('/api/v1/client/conversations') && call.method === 'GET') {
      return jsonResponse({ messages })
    }
    if (call.url.endsWith('/api/v1/widget/messages')) {
      if (sendResponder) return sendResponder({ json: call.json })
      const body = call.json as Record<string, unknown>
      return jsonResponse(
        {
          conversationId: (body.conversationId as string) ?? 'conv-new',
          message: makeMessage({
            id: `srv-${Math.random().toString(36).slice(2, 8)}`,
            conversationId: (body.conversationId as string) ?? 'conv-new',
            seqNum: 100,
            bodyMarkdown: body.bodyMarkdown as string,
            actorType: 'contact'
          })
        },
        201
      )
    }
    return jsonResponse({ error: 'not found' }, 404)
  })
  const session = createSubizaSession({
    apiUrl: 'https://api.test',
    workspaceId: 'ws-1',
    storage: createMemoryStorage(),
    fetcher: fake.fetcher,
    webSocketConstructor: FakeWebSocket as unknown as WebSocketConstructor
  })
  return { session, fake, token }
}

async function connectAndOpen(session: SubizaSession) {
  await session.connect()
  // The realtime connect chain trails session connect by a few microtasks
  // (token resolution → socket construction); wait until the instance exists.
  for (let i = 0; i < 20 && FakeWebSocket.instances.length === 0; i++) {
    await flushMicrotasks()
  }
  if (FakeWebSocket.instances.length > 0) FakeWebSocket.latest().simulateOpen()
  await flushMicrotasks()
}

describe('conversation controller — lifecycle', () => {
  it('seeds from the init payload without a REST fetch', async () => {
    const seed = [makeMessage({ id: 'm-1', seqNum: 1, actorType: 'agent' })]
    const { session } = createHarness({ messages: seed })
    const controller = session.conversation()
    await connectAndOpen(session)
    const state = controller.getState()
    expect(state.status).toBe('ready')
    expect(state.messages).toHaveLength(1)
    expect(state.conversationId).toBe('conv-1')
    controller.destroy()
    session.destroy()
  })

  it('loads messages over REST when no seed exists', async () => {
    const initial = [makeMessage({ id: 'm-2', seqNum: 2 })]
    const { session, fake } = createHarness({ messages: initial })
    await session.connect()
    // Controller created for a different conversation: init seed must not leak in.
    const controller = session.conversation({ conversationId: 'conv-other' })
    await flushMicrotasks()
    await flushMicrotasks()
    expect(controller.getState().status).toBe('ready')
    expect(controller.getState().messages.map((m) => m.id)).toEqual(['m-2'])
    expect(
      fake.calls.some((c) => c.url.includes('/api/v1/client/conversations/conv-other/messages'))
    ).toBe(true)
    controller.destroy()
    session.destroy()
  })

  it('stays empty-but-ready when there is no conversation yet', async () => {
    const { session } = createHarness({ conversationId: null, messages: [] })
    await session.connect()
    const controller = session.conversation({ conversationId: null })
    expect(controller.getState().status).toBe('ready')
    expect(controller.getState().messages).toHaveLength(0)
    expect(controller.getState().conversationId).toBeNull()
    controller.destroy()
    session.destroy()
  })
})

describe('conversation controller — sending', () => {
  it('optimistically echoes then replaces with the confirmed message', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    const states: string[][] = []
    controller.subscribe((state) =>
      states.push(state.messages.map((m) => m.localState ?? 'confirmed'))
    )
    await controller.send({ bodyMarkdown: 'hello world' })
    const final = controller.getState()
    expect(final.sending).toBe(false)
    expect(final.messages).toHaveLength(1)
    expect(final.messages[0]?.localState).toBeUndefined()
    expect(final.messages[0]?.bodyMarkdown).toBe('hello world')
    // An intermediate state showed the pending echo
    expect(states.some((s) => s.includes('pending'))).toBe(true)
    controller.destroy()
    session.destroy()
  })

  it('adopts the server conversation id on first send', async () => {
    const { session } = createHarness({ conversationId: null })
    await session.connect()
    const controller = session.conversation({ conversationId: null })
    await flushMicrotasks()
    FakeWebSocket.latest().simulateOpen()
    await controller.send({ bodyMarkdown: 'first message' })
    expect(controller.getState().conversationId).toBe('conv-new')
    controller.destroy()
    session.destroy()
  })

  it('marks failed echoes and retries them with the original input', async () => {
    let attempts = 0
    const { session, fake } = createHarness({
      sendResponder: () => {
        attempts += 1
        if (attempts === 1) return jsonResponse({ error: 'boom' }, 500)
        return jsonResponse(
          {
            conversationId: 'conv-1',
            message: makeMessage({ id: 'srv-1', seqNum: 50, bodyMarkdown: 'retry me' })
          },
          201
        )
      }
    })
    const controller = session.conversation()
    await connectAndOpen(session)
    await controller.send({ bodyMarkdown: 'retry me', attachmentIds: ['att-1'] })
    const echo = controller.getState().messages[0]
    expect(echo?.localState).toBe('failed')
    expect(controller.getState().error).toBeTruthy()

    await controller.retryLocal(must(echo?.localId, 'echo localId'))
    const final = controller.getState()
    expect(final.messages).toHaveLength(1)
    expect(final.messages[0]?.id).toBe('srv-1')
    expect(final.messages[0]?.localState).toBeUndefined()
    // The retry preserved attachments
    const sendCalls = fake.calls.filter((c) => c.url.endsWith('/api/v1/widget/messages'))
    expect(jsonOf(sendCalls.at(-1)).attachmentIds).toEqual(['att-1'])
    controller.destroy()
    session.destroy()
  })

  it('discards failed echoes', async () => {
    const { session } = createHarness({
      sendResponder: () => jsonResponse({ error: 'boom' }, 500)
    })
    const controller = session.conversation()
    await connectAndOpen(session)
    await controller.send({ bodyMarkdown: 'doomed' })
    const echo = controller.getState().messages[0]
    expect(echo?.localState).toBe('failed')
    controller.discardLocal(must(echo?.localId, 'echo localId'))
    expect(controller.getState().messages).toHaveLength(0)
    controller.destroy()
    session.destroy()
  })

  it('ignores empty sends', async () => {
    const { session, fake } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    await controller.send({ bodyMarkdown: '   ' })
    expect(fake.calls.some((c) => c.url.endsWith('/api/v1/widget/messages'))).toBe(false)
    expect(controller.getState().messages).toHaveLength(0)
    controller.destroy()
    session.destroy()
  })
})

describe('conversation controller — realtime merge', () => {
  it('merges live messages with dedupe and ordering', async () => {
    const seed = [makeMessage({ id: 'm-1', seqNum: 1 })]
    const { session } = createHarness({ messages: seed })
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-3', seqNum: 3, actorType: 'agent' })
    })
    ws.simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-2', seqNum: 2, actorType: 'agent' })
    })
    // Duplicate delivery must not double-append
    ws.simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-3', seqNum: 3, actorType: 'agent' })
    })
    const messages = controller.getState().messages
    expect(messages.map((m) => m.id)).toEqual(['m-1', 'm-2', 'm-3'])
    controller.destroy()
    session.destroy()
  })

  it('ignores live frames for other conversations', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    FakeWebSocket.latest().simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-x', seqNum: 9, conversationId: 'conv-other' })
    })
    expect(controller.getState().messages).toHaveLength(0)
    controller.destroy()
    session.destroy()
  })

  it('merges sync batches and refreshes on sync.required', async () => {
    const { session, fake } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.simulateMessage({
      type: 'sync.batch',
      events: [makeMessage({ id: 'm-7', seqNum: 7 })],
      lastSeq: 7
    })
    expect(controller.getState().messages.map((m) => m.id)).toContain('m-7')

    const callsBefore = fake.calls.filter(
      (c) => c.url.includes('/messages') && c.method === 'GET'
    ).length
    ws.simulateMessage({ type: 'sync.required', reason: 'Gap exceeds 500 events' })
    await flushMicrotasks()
    await flushMicrotasks()
    const callsAfter = fake.calls.filter(
      (c) => c.url.includes('/messages') && c.method === 'GET'
    ).length
    expect(callsAfter).toBeGreaterThan(callsBefore)
    controller.destroy()
    session.destroy()
  })
})

describe('conversation controller — typing and read receipts', () => {
  it('exposes agent typing state and clears it on agent messages', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.simulateMessage({
      type: 'presence.typing',
      conversationId: 'conv-1',
      typers: [
        { userId: 'u-1', name: 'Agent A', actorType: 'agent' },
        { userId: 'c-1', name: 'Visitor', actorType: 'contact' }
      ]
    })
    // Contact typers are filtered out — the widget never sees its own echo.
    expect(controller.getState().typingActors).toEqual([
      { userId: 'u-1', name: 'Agent A', actorType: 'agent' }
    ])
    ws.simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-a', seqNum: 3, actorType: 'agent' })
    })
    expect(controller.getState().typingActors).toEqual([])
    controller.destroy()
    session.destroy()
  })

  it('clears typing state when the snapshot empties', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.simulateMessage({
      type: 'presence.typing',
      conversationId: 'conv-1',
      typers: [{ userId: 'u-1', name: 'Agent A', actorType: 'agent' }]
    })
    expect(controller.getState().typingActors).toHaveLength(1)
    ws.simulateMessage({ type: 'presence.typing', conversationId: 'conv-1', typers: [] })
    expect(controller.getState().typingActors).toHaveLength(0)
    controller.destroy()
    session.destroy()
  })

  it('sends outbound typing frames edge-triggered through the socket', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.sent.length = 0
    controller.setTyping(true)
    controller.setTyping(true) // repeat while already typing — no duplicate frame
    const frames = ws.sentJson() as Array<Record<string, unknown>>
    const typingFrames = frames.filter((f) => f.type === 'presence.typing')
    expect(typingFrames).toEqual([
      { type: 'presence.typing', conversationId: 'conv-1', isTyping: true }
    ])
    controller.setTyping(false)
    const after = ws.sentJson() as Array<Record<string, unknown>>
    expect(after.filter((f) => f.type === 'presence.typing')).toHaveLength(2)
    controller.destroy()
    session.destroy()
  })

  it('sends read receipts for the newest support message, deduped', async () => {
    const seed = [
      makeMessage({ id: 'm-1', seqNum: 1, actorType: 'contact' }),
      makeMessage({ id: 'm-2', seqNum: 2, actorType: 'agent' }),
      makeMessage({ id: 'm-3', seqNum: 3, actorType: 'ai_agent' })
    ]
    const { session } = createHarness({ messages: seed })
    const controller = session.conversation()
    await connectAndOpen(session)
    const ws = FakeWebSocket.latest()
    ws.sent.length = 0
    controller.markRead()
    controller.markRead() // duplicate — nothing new to report
    const reads = (ws.sentJson() as Array<Record<string, unknown>>).filter(
      (f) => f.type === 'message.read'
    )
    expect(reads).toEqual([{ type: 'message.read', conversationId: 'conv-1', seqNum: 3 }])
    controller.destroy()
    session.destroy()
  })

  it('marks contact messages read when agents read them', async () => {
    const seed = [
      makeMessage({ id: 'mine-1', seqNum: 1, actorType: 'contact' }),
      makeMessage({ id: 'mine-2', seqNum: 2, actorType: 'contact' }),
      makeMessage({ id: 'theirs', seqNum: 3, actorType: 'agent' })
    ]
    const { session } = createHarness({ messages: seed })
    const controller = session.conversation()
    await connectAndOpen(session)
    FakeWebSocket.latest().simulateMessage({
      type: 'message.read',
      conversationId: 'conv-1',
      seqNum: 2,
      readerType: 'agent',
      readAt: '2025-01-01T00:00:00Z'
    })
    const messages = controller.getState().messages
    expect(messages.find((m) => m.id === 'mine-1')?.deliveryStatus).toBe('read')
    expect(messages.find((m) => m.id === 'mine-2')?.deliveryStatus).toBe('read')
    // The agent's own message is untouched
    expect(messages.find((m) => m.id === 'theirs')?.deliveryStatus ?? null).toBeNull()
    controller.destroy()
    session.destroy()
  })

  it('tracks support presence and clears typing when support goes offline', async () => {
    const { session } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    expect(controller.getState().supportOnline).toBe(true)
    const ws = FakeWebSocket.latest()
    ws.simulateMessage({
      type: 'presence.typing',
      conversationId: 'conv-1',
      typers: [{ userId: 'u-1', name: 'A', actorType: 'agent' }]
    })
    ws.simulateMessage({ type: 'presence.support', online: false, onlineAgents: 0 })
    expect(controller.getState().supportOnline).toBe(false)
    expect(controller.getState().typingActors).toHaveLength(0)
    controller.destroy()
    session.destroy()
  })
})

describe('conversation controller — polling fallback', () => {
  it('polls REST while the socket is disconnected', async () => {
    const { session, fake } = createHarness()
    const controller = session.conversation()
    await connectAndOpen(session)
    // Disconnect: polling kicks in within one poll interval (5s default).
    FakeWebSocket.latest().simulateClose(1006)
    expect(controller.getState().connected).toBe(false)
    const before = fake.calls.filter(
      (c) => c.url.includes('/messages') && c.method === 'GET'
    ).length
    await new Promise((resolve) => setTimeout(resolve, 5300))
    const after = fake.calls.filter((c) => c.url.includes('/messages') && c.method === 'GET').length
    expect(after).toBeGreaterThan(before)
    controller.destroy()
    session.destroy()
  }, 10_000)
})

describe('conversation controller — edge cases', () => {
  it('inherits connected=true on a second controller when socket is already open', async () => {
    const { session } = createHarness()
    const first = session.conversation()
    await connectAndOpen(session)
    const second = session.conversation({ conversationId: 'conv-1' })
    expect(second.getState().connected).toBe(true)
    first.destroy()
    second.destroy()
    session.destroy()
  })

  it('prevents live frames from hijacking a pinned-null controller', async () => {
    const { session } = createHarness()
    const follow = session.conversation()
    await connectAndOpen(session)
    const pinnedNull = session.conversation({ conversationId: null })
    FakeWebSocket.latest().simulateMessage({
      type: 'timeline.event.created',
      message: makeMessage({ id: 'm-other', seqNum: 20, conversationId: 'conv-other' })
    })
    expect(pinnedNull.getState().conversationId).toBeNull()
    expect(pinnedNull.getState().messages).toHaveLength(0)
    follow.destroy()
    pinnedNull.destroy()
    session.destroy()
  })

  it('transitions pinned initial load failures to status=error and updates delivery status on refresh', async () => {
    let failFirst = true
    const token = makeToken()
    const initialMsg = makeMessage({
      id: 'm-1',
      seqNum: 1,
      actorType: 'contact',
      deliveryStatus: 'sent'
    })
    const updatedMsg = makeMessage({
      id: 'm-1',
      seqNum: 1,
      actorType: 'contact',
      deliveryStatus: 'read',
      readAt: '2026-01-01T00:01:00Z'
    })
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) {
        return jsonResponse({
          sessionToken: token,
          anonymousToken: 'anon-1',
          contactId: 'contact-1',
          merged: false,
          conversationId: 'conv-1',
          supportOnline: true,
          lastSeq: 1,
          branding: { workspaceName: 'Acme', brandColor: '#000', defaultLocale: 'en' },
          messages: [initialMsg]
        })
      }
      if (call.url.includes('/messages') && call.method === 'GET') {
        if (failFirst) {
          failFirst = false
          return jsonResponse({ error: 'server error' }, 500)
        }
        return jsonResponse({ messages: [updatedMsg] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: fake.fetcher,
      webSocketConstructor: FakeWebSocket as unknown as WebSocketConstructor
    })
    await session.connect()
    const pinned = session.conversation({ conversationId: 'conv-other' })
    await flushMicrotasks()
    await flushMicrotasks()
    expect(pinned.getState().status).toBe('error')

    await pinned.refresh()
    expect(pinned.getState().status).toBe('ready')
    await pinned.refresh()
    expect(pinned.getState().messages[0]?.deliveryStatus).toBe('read')
    pinned.destroy()
    session.destroy()
  })

  it('does not burn markRead dedupe while socket is disconnected', async () => {
    const seed = [makeMessage({ id: 'm-1', seqNum: 5, actorType: 'agent' })]
    const { session } = createHarness({ messages: seed })
    const controller = session.conversation()
    await session.connect()
    await flushMicrotasks()
    // Socket has not opened yet — markRead must not record seq 5 as sent.
    controller.markRead()
    FakeWebSocket.latest().simulateOpen()
    await flushMicrotasks()
    controller.markRead()
    const reads = (FakeWebSocket.latest().sentJson() as Array<Record<string, unknown>>).filter(
      (f) => f.type === 'message.read'
    )
    expect(reads).toEqual([{ type: 'message.read', conversationId: 'conv-1', seqNum: 5 }])
    controller.destroy()
    session.destroy()
  })
})
