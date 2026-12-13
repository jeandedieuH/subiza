import { describe, expect, it } from 'bun:test'
import { SubizaApiError, SubizaNetworkError } from '../client-errors'
import { createSubizaSession } from '../client-session'
import { createMemoryStorage } from '../client-storage'
import { decodeSubizaToken } from '../client-token'
import { createFakeFetch, jsonOf, jsonResponse, makeToken, must } from './client-test-utils'

function initResponse(token: string, overrides: Record<string, unknown> = {}) {
  return {
    sessionToken: token,
    anonymousToken: 'anon-12345678',
    contactId: 'contact-1',
    merged: false,
    conversationId: 'conv-1',
    csatUrl: null,
    supportOnline: true,
    lastSeq: 5,
    branding: { workspaceName: 'Acme', brandColor: '#D6A829', defaultLocale: 'en' },
    messages: [],
    ...overrides
  }
}

describe('decodeSubizaToken', () => {
  it('decodes claims from a well-formed sw1 token', () => {
    const token = makeToken({ workspaceId: 'ws-1', contactId: 'c-1', anonymousToken: 'a' })
    const claims = decodeSubizaToken(token)
    expect(claims?.workspaceId).toBe('ws-1')
    expect(claims?.contactId).toBe('c-1')
    expect(claims?.anonymousToken).toBe('a')
    expect(typeof claims?.exp).toBe('number')
  })

  it('returns null for malformed tokens', () => {
    expect(decodeSubizaToken('')).toBeNull()
    expect(decodeSubizaToken('sw1')).toBeNull()
    expect(decodeSubizaToken('sw1..sig')).toBeNull()
    expect(decodeSubizaToken('sw1.not-base64!!.sig')).toBeNull()
    expect(decodeSubizaToken('other.aaa.bbb')).toBeNull()
  })
})

describe('createSubizaSession — self-service mode', () => {
  it('connects through init and persists the anonymous token', async () => {
    const storage = createMemoryStorage()
    const token = makeToken()
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) return jsonResponse(initResponse(token))
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      identity: { userId: 'user-1', userHash: 'abc', name: 'Jane' },
      storage,
      fetcher: fake.fetcher
    })

    const info = await session.connect()
    expect(info?.contactId).toBe('contact-1')
    expect(info?.branding.workspaceName).toBe('Acme')
    expect(session.mode).toBe('self-service')
    expect(session.info?.conversationId).toBe('conv-1')

    const initCall = fake.calls.find((c) => c.url.endsWith('/api/v1/widget/init'))
    expect(jsonOf(initCall).workspaceId).toBe('ws-1')
    expect(jsonOf(initCall).userId).toBe('user-1')

    // Anonymous token persisted for visitor continuity across restarts
    const storedKey = `subiza:client:v1|https://api.test|ws-1|anonymous-token`
    expect(await storage.getItem(storedKey)).toBe('anon-12345678')
    session.destroy()
  })

  it('reuses the stored anonymous token on the next session', async () => {
    const storage = createMemoryStorage()
    await storage.setItem('subiza:client:v1|https://api.test|ws-1|anonymous-token', 'anon-existing')
    const fake = createFakeFetch(() => jsonResponse(initResponse(makeToken())))
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage,
      fetcher: fake.fetcher
    })
    await session.connect()
    expect(jsonOf(fake.calls[0]).anonymousToken).toBe('anon-existing')
    session.destroy()
  })

  it('attaches the bearer token to resource calls', async () => {
    const token = makeToken()
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) return jsonResponse(initResponse(token))
      if (call.url.includes('/api/v1/client/conversations')) {
        return jsonResponse({ conversations: [{ id: 'conv-1' }] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: fake.fetcher
    })
    const result = await session.conversations.list()
    expect(result.conversations).toHaveLength(1)
    const listCall = fake.calls.find((c) => c.url.includes('/api/v1/client/conversations'))
    expect(listCall?.authorization).toBe(`Bearer ${token}`)
    session.destroy()
  })

  it('renews once and retries when a call unexpectedly 401s', async () => {
    const expired = makeToken({ expiresInSeconds: 3600 })
    const fresh = makeToken({ expiresInSeconds: 7200, contactId: 'contact-1' })
    let initCount = 0
    let listCount = 0
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) {
        initCount += 1
        return jsonResponse(initResponse(initCount === 1 ? expired : fresh))
      }
      if (call.url.includes('/api/v1/client/conversations')) {
        listCount += 1
        // First attempt with the original token is rejected as expired.
        if (listCount === 1) return jsonResponse({ error: 'Invalid or expired client token' }, 401)
        return jsonResponse({ conversations: [] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: fake.fetcher
    })
    const result = await session.conversations.list()
    expect(result.conversations).toEqual([])
    expect(initCount).toBe(2) // initial connect + forced renewal
    expect(listCount).toBe(2) // original + exactly one retry
    expect(
      fake.calls.filter((c) => c.url.includes('client/conversations')).at(-1)?.authorization
    ).toBe(`Bearer ${fresh}`)
    session.destroy()
  })

  it('maps HTTP errors to SubizaApiError and transport failures to SubizaNetworkError', async () => {
    const failing = createFakeFetch(() => jsonResponse({ error: 'Workspace is suspended' }, 403))
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: failing.fetcher
    })
    const error = await session.connect().catch((e) => e)
    expect(error).toBeInstanceOf(SubizaApiError)
    expect((error as SubizaApiError).status).toBe(403)
    expect((error as SubizaApiError).message).toBe('Workspace is suspended')
    session.destroy()

    const offline = createFakeFetch(() => {
      throw new TypeError('fetch failed')
    })
    const offlineSession = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: offline.fetcher
    })
    const networkError = await offlineSession.connect().catch((e) => e)
    expect(networkError).toBeInstanceOf(SubizaNetworkError)
    offlineSession.destroy()
  })

  it('renews proactively when the token nears expiry', async () => {
    // A 60s TTL hits the minimum renewal margin, so renewal fires almost immediately.
    const shortLived = makeToken({ expiresInSeconds: 60 })
    let initCount = 0
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) {
        initCount += 1
        return jsonResponse(initResponse(makeToken({ expiresInSeconds: 7200 })))
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: fake.fetcher
    })
    // Seed with a nearly-expired token through updateToken to control timing precisely.
    await session.connect()
    expect(initCount).toBe(1)
    session.updateToken(shortLived)
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(initCount).toBeGreaterThanOrEqual(2)
    session.destroy()
  })

  it('sends messages through the widget endpoint with full input passthrough', async () => {
    const token = makeToken()
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) return jsonResponse(initResponse(token))
      if (call.url.endsWith('/api/v1/widget/messages')) {
        return jsonResponse(
          {
            conversationId: 'conv-1',
            message: { id: 'msg-1', seqNum: 6 }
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
      fetcher: fake.fetcher
    })
    await session.messages.send({
      conversationId: 'conv-1',
      bodyMarkdown: 'hi there',
      attachmentIds: ['att-1'],
      replyToEventId: 'msg-0'
    })
    const sendCall = fake.calls.find((c) => c.url.endsWith('/api/v1/widget/messages'))
    const body = sendCall?.json as Record<string, unknown>
    expect(body.bodyMarkdown).toBe('hi there')
    expect(body.attachmentIds).toEqual(['att-1'])
    expect(body.replyToEventId).toBe('msg-0')
    expect(sendCall?.authorization).toBe(`Bearer ${token}`)
    session.destroy()
  })

  it('submits csat without any bearer token', async () => {
    const token = makeToken()
    const fake = createFakeFetch((call) => {
      if (call.url.endsWith('/api/v1/widget/init')) return jsonResponse(initResponse(token))
      if (call.url.endsWith('/api/v1/csat')) {
        return jsonResponse({ rating: { id: 'r-1', score: 5 } }, 201)
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher: fake.fetcher
    })
    await session.connect()
    const result = await session.csat.submit({ token: 'csat-token', score: 5 })
    expect(result.rating.score).toBe(5)
    const csatCall = fake.calls.find((c) => c.url.endsWith('/api/v1/csat'))
    expect(csatCall?.authorization).toBeNull()
    session.destroy()
  })
})

describe('createSubizaSession — external-token mode', () => {
  it('uses the token provider and renews through it on 401', async () => {
    const tokens = [makeToken({ contactId: 'c-1' }), makeToken({ contactId: 'c-1' })]
    let providerCalls = 0
    let listAttempts = 0
    const fake = createFakeFetch((call) => {
      if (call.url.includes('/api/v1/client/conversations')) {
        listAttempts += 1
        if (listAttempts === 1) return jsonResponse({ error: 'expired' }, 401)
        return jsonResponse({ conversations: [{ id: 'conv-9' }] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test/',
      tokenProvider: () => {
        providerCalls += 1
        return tokens[Math.min(providerCalls - 1, tokens.length - 1)] as string
      },
      fetcher: fake.fetcher
    })
    expect(session.mode).toBe('external-token')
    const result = await session.conversations.list()
    expect(result.conversations[0]?.id).toBe('conv-9')
    expect(providerCalls).toBe(2) // initial + renewal after the 401
    // The widget init endpoint must never be hit in this mode.
    expect(fake.calls.some((c) => c.url.includes('/api/v1/widget/init'))).toBe(false)
    session.destroy()
  })

  it('supports imperative token updates', async () => {
    const manual = makeToken({ contactId: 'c-2' })
    const fake = createFakeFetch((call) => {
      if (call.url.includes('/api/v1/client/conversations')) {
        return jsonResponse({ conversations: [] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    })
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      tokenProvider: () => makeToken(),
      fetcher: fake.fetcher
    })
    session.updateToken(manual)
    await session.conversations.list()
    const listCall = fake.calls.find((c) => c.url.includes('client/conversations'))
    expect(listCall?.authorization).toBe(`Bearer ${manual}`)
    session.destroy()
  })

  it('strips trailing slashes from apiUrl', async () => {
    const fake = createFakeFetch(() => jsonResponse({ conversations: [] }))
    const session = createSubizaSession({
      apiUrl: 'https://api.test///',
      tokenProvider: () => makeToken(),
      fetcher: fake.fetcher
    })
    expect(session.apiUrl).toBe('https://api.test')
    await session.conversations.list()
    expect(must(fake.calls[0], 'first fetch call').url.startsWith('https://api.test/api/v1/')).toBe(
      true
    )
    session.destroy()
  })
})

describe('mintClientToken server helper', () => {
  it('posts to the workspace client-tokens endpoint with the api key', async () => {
    const { mintClientToken } = await import('../server')
    const fake = createFakeFetch(() =>
      jsonResponse({ token: 'sw1.x.y', expiresInSeconds: 86400 }, 201)
    )
    const result = await mintClientToken({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      apiKey: 'szk_test',
      contactId: 'contact-1',
      ttlSeconds: 3600,
      fetcher: fake.fetcher
    })
    expect(result.token).toBe('sw1.x.y')
    const call = fake.calls[0]
    expect(call?.url).toBe('https://api.test/api/v1/public/workspaces/ws-1/client-tokens')
    expect(call?.authorization).toBe('Bearer szk_test')
    expect(jsonOf(call).contactId).toBe('contact-1')
    expect(jsonOf(call).ttlSeconds).toBe(3600)
  })

  it('surfaces api errors and re-exports error classes from server subpath', async () => {
    const serverMod = await import('../server')
    const fake = createFakeFetch(() =>
      jsonResponse({ error: 'Invalid or insufficient API key' }, 401)
    )
    const error = await serverMod
      .mintClientToken({
        apiUrl: 'https://api.test',
        workspaceId: 'ws-1',
        apiKey: 'szk_bad',
        contactId: 'contact-1',
        fetcher: fake.fetcher
      })
      .catch((e) => e)
    expect(error).toBeInstanceOf(serverMod.SubizaApiError)
    expect(error).toBeInstanceOf(SubizaApiError)
    expect((error as SubizaApiError).status).toBe(401)
  })
})

describe('createSubizaSession — resilience & uploads', () => {
  it('preserves File.name during attachment uploads', async () => {
    const token = makeToken()
    let uploadedFilename: string | null = null
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/api/v1/widget/init')) return jsonResponse(initResponse(token))
      if (url.endsWith('/api/v1/widget/attachments')) {
        const body = init?.body as FormData
        const entry = body.get('file')
        uploadedFilename = entry instanceof File ? entry.name : null
        return jsonResponse(
          {
            attachment: {
              id: 'att-1',
              filename: 'receipt.png',
              mimeType: 'image/png',
              sizeBytes: 3,
              url: '/api/v1/widget/attachments/att-1'
            }
          },
          201
        )
      }
      return jsonResponse({ error: 'not found' }, 404)
    }) as typeof fetch
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: createMemoryStorage(),
      fetcher
    })
    const file = new File(['abc'], 'receipt.png', { type: 'image/png' })
    await session.attachments.upload({ file })
    expect(uploadedFilename === 'receipt.png').toBe(true)
    session.destroy()
  })

  it('forces renewal in ensureToken when the cached token is already expired', async () => {
    const expired = makeToken({ expiresInSeconds: -10 })
    const fresh = makeToken({ expiresInSeconds: 3600 })
    let providerCalls = 0
    const fake = createFakeFetch(() => jsonResponse({ conversations: [] }))
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      tokenProvider: () => {
        providerCalls += 1
        return fresh
      },
      fetcher: fake.fetcher
    })
    session.updateToken(expired)
    await session.conversations.list()
    expect(providerCalls).toBe(1)
    expect(fake.calls[0]?.authorization).toBe(`Bearer ${fresh}`)
    session.destroy()
  })

  it('survives storage.getItem failures during init', async () => {
    const fake = createFakeFetch(() => jsonResponse(initResponse(makeToken())))
    const session = createSubizaSession({
      apiUrl: 'https://api.test',
      workspaceId: 'ws-1',
      storage: {
        getItem: () => {
          throw new Error('storage locked')
        },
        setItem: () => {
          throw new Error('storage locked')
        },
        removeItem: () => undefined
      },
      fetcher: fake.fetcher
    })
    const info = await session.connect()
    expect(info?.contactId).toBe('contact-1')
    session.destroy()
  })
})
