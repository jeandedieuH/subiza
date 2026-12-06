import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { decryptSecret } from '@subiza/auth'
import {
  channelConnections,
  createDbClients,
  type DbClients,
  eq,
  users,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { generateUuidV7 } from '@subiza/shared'
import {
  createIntegrationOAuthModule,
  signIntegrationOAuthState,
  verifyIntegrationOAuthState
} from '../modules/integrations/oauth'
import { createAuthPlugin } from '../plugins/auth'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

const keyConfig = {
  currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  previousKeysRaw: ''
}

function testEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: keyConfig.currentKeyHex,
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent',
    SLACK_CLIENT_ID: 'slack-client-id',
    SLACK_CLIENT_SECRET: 'slack-client-secret',
    SLACK_SIGNING_SECRET: 'slack-signing-secret'
  })
}

describe.skipIf(!hasDbEnv)('M10 integration OAuth (PostgreSQL)', () => {
  let clients: DbClients
  let app: ReturnType<typeof createIntegrationOAuthModule>
  const env = testEnv()
  const workspaceId = generateUuidV7()
  const userId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(users).values({
        id: userId,
        name: 'OAuth Admin',
        email: 'oauth-admin@example.com'
      })
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `m10-oauth-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M10 OAuth test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(workspaceMembers).values({ workspaceId, userId, role: 'admin' })
    })

    const authPlugin = createAuthPlugin({
      auth: {
        api: {
          getSession: async () => ({
            user: { id: userId, email: 'oauth-admin@example.com' },
            session: { id: 'test-session' }
          })
        }
      } as never,
      env
    })
    app = createIntegrationOAuthModule({
      dbClients: clients,
      authPlugin,
      keyConfig,
      env,
      exchangeCodeImpl: async () =>
        ({
          name: 'Slack — Test',
          config: {
            botToken: 'xoxb-test-token',
            teamId: 'T123',
            teamName: 'Test',
            oauthConnected: true,
            alertsOnly: false
          }
        }) as never,
      listSlackChannelsImpl: async () => [{ id: 'C123', name: 'support', private: false }]
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.adminDb.delete(users).where(eq(users.id, userId))
    await clients.close()
  })

  test('signs and verifies CSRF state and rejects tampering', () => {
    const state = signIntegrationOAuthState(env.BETTER_AUTH_SECRET, {
      provider: 'slack',
      workspaceId,
      userId,
      nonce: 'test-nonce-123',
      exp: Math.floor(Date.now() / 1000) + 120
    })
    expect(verifyIntegrationOAuthState(env.BETTER_AUTH_SECRET, state)?.workspaceId).toBe(
      workspaceId
    )
    expect(verifyIntegrationOAuthState(env.BETTER_AUTH_SECRET, `${state}x`)).toBeNull()
    expect(verifyIntegrationOAuthState('wrong-secret', state)).toBeNull()
  })

  test('start redirects to Slack with verifiable workspace/user state', async () => {
    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/workspaces/${workspaceId}/integrations/oauth/slack/start`
      )
    )
    expect(res.status).toBe(302)
    const location = new URL(res.headers.get('location') ?? '')
    expect(location.origin).toBe('https://slack.com')
    const state = verifyIntegrationOAuthState(
      env.BETTER_AUTH_SECRET,
      location.searchParams.get('state') ?? ''
    )
    expect(state?.workspaceId).toBe(workspaceId)
    expect(state?.userId).toBe(userId)
  })

  test('callback rejects bad state and stores exchanged tokens encrypted', async () => {
    const bad = await app.handle(
      new Request('http://localhost/api/v1/integrations/oauth/slack/callback?code=x&state=forged')
    )
    expect(bad.status).toBe(302)
    expect(bad.headers.get('location')).toContain('result=error')

    const state = signIntegrationOAuthState(env.BETTER_AUTH_SECRET, {
      provider: 'slack',
      workspaceId,
      userId,
      nonce: 'callback-nonce',
      exp: Math.floor(Date.now() / 1000) + 120
    })
    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/integrations/oauth/slack/callback?code=test-code&state=${encodeURIComponent(state)}`
      )
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('result=connected')

    const [row] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.workspaceId, workspaceId))
    expect(row?.provider).toBe('slack')
    const plaintext = decryptSecret({
      ciphertext: row?.configEncrypted ?? '',
      workspaceId,
      keyConfig
    })
    const config = JSON.parse(plaintext) as Record<string, unknown>
    expect(config.botToken).toBe('xoxb-test-token')
    expect(config.signingSecret).toBe('slack-signing-secret')
    expect(row?.configEncrypted).not.toContain('xoxb-test-token')
  })

  test('lists Slack channels and persists channel/alertsOnly selection', async () => {
    const [row] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.workspaceId, workspaceId))
    expect(row).toBeTruthy()
    if (!row) return

    const channelsRes = await app.handle(
      new Request(
        `http://localhost/api/v1/workspaces/${workspaceId}/integrations/${row.id}/slack-channels`
      )
    )
    expect(channelsRes.status).toBe(200)
    expect(await channelsRes.json()).toEqual({
      channels: [{ id: 'C123', name: 'support', private: false }]
    })

    const patchRes = await app.handle(
      new Request(
        `http://localhost/api/v1/workspaces/${workspaceId}/integrations/${row.id}/config`,
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ defaultChannel: 'C123', alertsOnly: true })
        }
      )
    )
    expect(patchRes.status).toBe(200)
    const [updated] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.id, row.id))
    const config = JSON.parse(
      decryptSecret({ ciphertext: updated?.configEncrypted ?? '', workspaceId, keyConfig })
    ) as Record<string, unknown>
    expect(config.defaultChannel).toBe('C123')
    expect(config.alertsOnly).toBe(true)
  })
})
