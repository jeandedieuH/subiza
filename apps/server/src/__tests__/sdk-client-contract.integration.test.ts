import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createAuth, signWidgetToken } from '@subiza/auth'
import { createSubizaSession, SubizaApiError, type SubizaSession } from '@subiza/core/client'
import {
  createDbClients,
  type DbClients,
  eq,
  kbArticles,
  kbCollections,
  withWorkspace,
  workspaceSequences,
  workspaces
} from '@subiza/db'
import { parseEnv } from '@subiza/env/server'

import {
  generateUuidV7,
  safeParsePublicId,
  widgetInitResponseSchema,
  widgetMessageSchema
} from '@subiza/shared'
import { createApp } from '../app'
import { createLogger } from '../libs/logger'

/**
 * Contract tests: the real published SDK client runs in-process against the
 * real Elysia app backed by real PostgreSQL. Two drift directions are covered
 * at once — the SDK must consume what the server actually returns, and the raw
 * payloads are re-validated against the server's own zod schemas.
 *
 * Not covered here by design: the WebSocket transport (app.handle cannot
 * upgrade sockets; realtime is unit-tested in @subiza/core) and attachment
 * uploads (needs object storage; unit-tested in @subiza/core).
 */

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

function createTestEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: appUrl,
    DATABASE_ADMIN_URL: adminUrl,
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent'
  })
}

/** Routes SDK HTTP traffic straight into the in-process Elysia app. */
function createAppFetchBridge(app: { handle: (request: Request) => Promise<Response> }) {
  const captured: Array<{ path: string; status: number; body: unknown }> = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(String(input), init)
    const response = await app.handle(request)
    // Clone before the SDK consumes the body so shapes can be zod-validated
    // independently of SDK parsing.
    const clone = response.clone()
    const path = new URL(String(input)).pathname
    captured.push({
      path,
      status: response.status,
      body: await clone.json().catch(() => null)
    })
    return response
  }) as typeof fetch
  return { fetcher, captured }
}

describe.skipIf(!hasDbEnv)('SDK client contract (PostgreSQL, in-process app)', () => {
  let clients: DbClients
  let app: { handle: (request: Request) => Promise<Response> }
  let env: ReturnType<typeof createTestEnv>
  const workspaceId = generateUuidV7()
  let sessions: SubizaSession[] = []

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    env = createTestEnv()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `sdk-contract-${workspaceId.slice(0, 8)}`,
        name: 'SDK contract test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(workspaceSequences).values({ workspaceId, lastSeq: 0 })
    })
    const auth = createAuth({
      db: clients.appDb,
      env,
      signupPolicy: () => ({ allowed: true })
    })
    app = await createApp({ env, dbClients: clients, auth, logger: createLogger('silent') })
    await (app as unknown as { modules: Promise<unknown> }).modules
  })

  afterAll(async () => {
    for (const session of sessions) session.destroy()
    sessions = []
    if (!clients) return
    // Row cleanup cascades through the workspace-scoped schema.
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
  })

  function trackSession(session: SubizaSession): SubizaSession {
    sessions.push(session)
    return session
  }

  test('self-service session connects, sends, lists — all shapes schema-valid', async () => {
    const bridge = createAppFetchBridge(app)
    const session = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        workspaceId,
        fetcher: bridge.fetcher
      })
    )

    const info = await session.connect()
    expect(info).not.toBeNull()
    expect(info?.conversationId).toBeNull() // brand-new visitor: no conversation yet
    expect(info?.branding.workspaceName).toBe('SDK contract test')

    // The init payload must satisfy the server's own response schema.
    const initCapture = bridge.captured.find((c) => c.path === '/api/v1/widget/init')
    expect(initCapture).toBeDefined()
    const parsedInit = widgetInitResponseSchema.safeParse(initCapture?.body)
    expect(parsedInit.success).toBe(true)

    // First message creates the conversation end-to-end.
    const sent = await session.messages.send({ bodyMarkdown: 'contract hello' })
    expect(sent.conversationId).toBeTruthy()
    expect(sent.message.bodyMarkdown).toBe('contract hello')
    expect(widgetMessageSchema.safeParse(sent.message).success).toBe(true)
    const sendCapture = bridge.captured.find((c) => c.path === '/api/v1/widget/messages')
    expect(sendCapture?.status).toBe(201)

    // The headless client API lists the conversation created through the widget endpoint —
    // proving the two surfaces share one conversation model as the SDK assumes.
    const list = await session.conversations.list()
    expect(list.conversations.length).toBeGreaterThan(0)
    const conversationIds = list.conversations.map((c) => c.id)
    expect(
      conversationIds.some(
        (id) =>
          sent.conversationId.endsWith(id.replace(/^[a-z]+_/i, '')) || sent.conversationId === id
      )
    ).toBe(true)

    // Messages round-trip through the client endpoint the controller uses.
    const messages = await session.conversations.listMessages({
      conversationId: sent.conversationId
    })
    expect(messages.messages.some((m) => m.id === sent.message.id)).toBe(true)
    for (const message of messages.messages) {
      expect(widgetMessageSchema.safeParse(message).success).toBe(true)
    }
  })

  test('conversation controller sends end-to-end against the real server', async () => {
    const bridge = createAppFetchBridge(app)
    const session = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        workspaceId,
        fetcher: bridge.fetcher
      })
    )
    // Controller created BEFORE connect — the follow-mode lazy binding must resolve.
    const controller = session.conversation()
    await session.connect()
    // Give the lazy binding promise chain a tick to resolve.
    await new Promise((resolve) => setTimeout(resolve, 10))

    const states: string[] = []
    controller.subscribe((state) => states.push(state.status))

    await controller.send({ bodyMarkdown: 'controller contract' })
    const final = controller.getState()
    expect(final.error).toBeNull()
    expect(final.messages.length).toBeGreaterThan(0)
    // The optimistic echo must be fully replaced by the server-confirmed message.
    expect(final.messages.every((m) => m.localState === undefined)).toBe(true)
    expect(final.messages.at(-1)?.bodyMarkdown).toBe('controller contract')
    expect(final.conversationId).toBeTruthy()
    expect(widgetMessageSchema.safeParse(final.messages.at(-1)).success).toBe(true)
    controller.destroy()
  })

  test('external-token mode authenticates with a backend-minted token', async () => {
    const bridge = createAppFetchBridge(app)
    // First create a contact through the self-service lane.
    const bootstrap = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        workspaceId,
        fetcher: bridge.fetcher
      })
    )
    const info = await bootstrap.connect()
    expect(info?.contactId).toBeTruthy()

    // The integrator backend mints a token — same signing path the client-tokens
    // endpoint uses — and the end-user session consumes it without any init call.
    // Token claims embed the raw contact UUID, not the public id the init payload returns.
    const contactUuid = safeParsePublicId('contact', info?.contactId as string)
    expect(contactUuid).toBeTruthy()
    const token = signWidgetToken({
      secret: env.BETTER_AUTH_SECRET,
      payload: {
        workspaceId,
        contactId: contactUuid as string,
        ttlSeconds: 3600
      }
    })
    let initCalled = false
    const countingBridge = createAppFetchBridge(app)
    const rawFetcher = countingBridge.fetcher
    countingBridge.fetcher = ((input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/api/v1/widget/init')) initCalled = true
      return rawFetcher(input, init)
    }) as typeof fetch

    const session = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        tokenProvider: () => token,
        fetcher: countingBridge.fetcher
      })
    )
    const list = await session.conversations.list()
    expect(Array.isArray(list.conversations)).toBe(true)
    expect(initCalled).toBe(false)
  })

  test('server rejects invalid tokens with 401 the SDK surfaces as SubizaApiError', async () => {
    const bridge = createAppFetchBridge(app)
    const session = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        tokenProvider: () => 'sw1.invalid.signature',
        fetcher: bridge.fetcher
      })
    )
    const error = await session.conversations.list().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SubizaApiError)
    expect((error as SubizaApiError).status).toBe(401)
  })

  test('visitor continuity: anonymous token reuse merges into the same contact', async () => {
    const bridge = createAppFetchBridge(app)
    const storage = new Map<string, string>()
    const adapter = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
      removeItem: (key: string) => {
        storage.delete(key)
      }
    }
    const first = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        workspaceId,
        storage: adapter,
        fetcher: bridge.fetcher
      })
    )
    const firstInfo = await first.connect()
    first.destroy()

    // A "restarted app" session with the same storage must resolve to the same contact.
    const second = trackSession(
      createSubizaSession({
        apiUrl: 'http://localhost',
        workspaceId,
        storage: adapter,
        fetcher: bridge.fetcher
      })
    )
    const secondInfo = await second.connect()
    expect(secondInfo?.contactId).toBe(firstInfo?.contactId)
  })

  test('widget init reports hasPublicArticles only when a published public article exists', async () => {
    const bridge = createAppFetchBridge(app)
    const initCheck = async () => {
      const response = await bridge.fetcher('http://localhost/api/v1/widget/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId })
      })
      expect(response.status).toBe(200)
      const parsed = widgetInitResponseSchema.parse(await response.json())
      return parsed.branding.hasPublicArticles
    }

    // No KB collections/articles yet -> false.
    expect(await initCheck()).toBe(false)

    const publicColId = generateUuidV7()
    const privateColId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(kbCollections).values([
        {
          id: publicColId,
          workspaceId,
          slug: `pub-${publicColId.slice(0, 8)}`,
          title: 'Public Guides',
          visibility: 'public'
        },
        {
          id: privateColId,
          workspaceId,
          slug: `priv-${privateColId.slice(0, 8)}`,
          title: 'Private Guides',
          visibility: 'private'
        }
      ])
      await tx.insert(kbArticles).values([
        {
          id: generateUuidV7(),
          workspaceId,
          collectionId: publicColId,
          slug: 'draft-guide',
          title: 'Draft Guide',
          contentMarkdown: 'Still a draft.',
          contentHash: 'draft-hash',
          status: 'draft'
        },
        {
          id: generateUuidV7(),
          workspaceId,
          collectionId: privateColId,
          slug: 'private-guide',
          title: 'Private Guide',
          contentMarkdown: 'Internal only.',
          contentHash: 'private-hash',
          status: 'published'
        }
      ])
    })

    // Draft public articles and published private articles must not enable the tab.
    expect(await initCheck()).toBe(false)

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(kbArticles).values({
        id: generateUuidV7(),
        workspaceId,
        collectionId: publicColId,
        slug: 'getting-started',
        title: 'Getting Started',
        contentMarkdown: 'Welcome to the help center.',
        contentHash: 'pub-hash',
        status: 'published',
        publishedAt: new Date()
      })
    })

    expect(await initCheck()).toBe(true)
  })
})
