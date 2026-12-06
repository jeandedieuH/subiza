import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { decryptSecret, encryptSecret } from '@subiza/auth'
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
  createEmailOAuthModule,
  signEmailOAuthState,
  verifyEmailOAuthState
} from '../modules/channels/email-oauth'
import { resolveUsableEmailConnectionConfig } from '../modules/channels/email-oauth-service'
import { listEmailConnections, loadImapTargets } from '../modules/channels/service'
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
    GMAIL_CLIENT_ID: 'gmail-client-id',
    GMAIL_CLIENT_SECRET: 'gmail-client-secret'
  })
}

function idToken(payload: Record<string, unknown>) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.signature`
}

describe.skipIf(!hasDbEnv)('M10 email OAuth (PostgreSQL)', () => {
  let clients: DbClients
  let app: ReturnType<typeof createEmailOAuthModule>
  const env = testEnv()
  const workspaceId = generateUuidV7()
  const userId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx
        .insert(users)
        .values({ id: userId, name: 'Mail Admin', email: 'mail-admin@example.com' })
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `m10-email-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M10 email OAuth test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(workspaceMembers).values({ workspaceId, userId, role: 'admin' })
    })
    const authPlugin = createAuthPlugin({
      auth: {
        api: {
          getSession: async () => ({
            user: { id: userId, email: 'mail-admin@example.com' },
            session: { id: 'test-session' }
          })
        }
      } as never,
      env
    })
    app = createEmailOAuthModule({
      dbClients: clients,
      authPlugin,
      keyConfig,
      env,
      exchangeCodeImpl: (async () => ({
        accessToken: 'gmail-access-1',
        refreshToken: 'gmail-refresh-1',
        expiresAt: new Date(Date.now() + 3600_000),
        scope: 'openid email gmail.readonly gmail.send',
        idToken: idToken({ email: 'support@example.com', name: 'Example Support' })
      })) as never
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.adminDb.delete(users).where(eq(users.id, userId))
    await clients.close()
  })

  test('signs state, rejects tampering, and redirects Gmail start', async () => {
    const state = signEmailOAuthState(env.BETTER_AUTH_SECRET, {
      provider: 'gmail',
      workspaceId,
      userId,
      nonce: 'email-nonce',
      exp: Math.floor(Date.now() / 1000) + 120
    })
    expect(verifyEmailOAuthState(env.BETTER_AUTH_SECRET, state)?.workspaceId).toBe(workspaceId)
    expect(verifyEmailOAuthState(env.BETTER_AUTH_SECRET, `${state}x`)).toBeNull()

    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/workspaces/${workspaceId}/channels/email/oauth/gmail/start`
      )
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('accounts.google.com')
  })

  test('callback stores Gmail OAuth config encrypted', async () => {
    const state = signEmailOAuthState(env.BETTER_AUTH_SECRET, {
      provider: 'gmail',
      workspaceId,
      userId,
      nonce: 'callback-nonce',
      exp: Math.floor(Date.now() / 1000) + 120
    })
    const res = await app.handle(
      new Request(
        `http://localhost/api/v1/channels/email/oauth/gmail/callback?code=test&state=${encodeURIComponent(state)}`
      )
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('emailOauth=connected')

    const [row] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.workspaceId, workspaceId))
    expect(row?.provider).toBe('email_oauth_gmail')
    expect(row?.configEncrypted).not.toContain('gmail-refresh-1')
    const config = JSON.parse(
      decryptSecret({ ciphertext: row?.configEncrypted ?? '', workspaceId, keyConfig })
    ) as Record<string, unknown>
    expect(config.emailAddress).toBe('support@example.com')
    expect(config.refreshToken).toBe('gmail-refresh-1')
    expect(config.replyDomain).toBe('example.com')

    // Operational wiring: OAuth rows are summarized for the platform and materialized as IMAP targets.
    const listed = await listEmailConnections({
      dbClients: clients,
      keyConfig,
      env,
      workspaceId,
      userId
    })
    expect(listed.ok).toBe(true)
    if (listed.ok) expect(listed.data.connections[0]?.provider).toBe('email_oauth_gmail')
    const targets = await loadImapTargets({ dbClients: clients, keyConfig })
    const target = targets.find((item) => item.connectionId === row?.id)
    expect(target?.config.imapUser).toBe('support@example.com')
    expect(target?.config.imapAccessToken).toBe('gmail-access-1')
  })

  test('parallel token refreshes serialize and persist one rotated refresh token', async () => {
    const [row] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.workspaceId, workspaceId))
    expect(row).toBeTruthy()
    if (!row) return

    const expired = {
      provider: 'email_oauth_gmail',
      clientId: 'gmail-client-id',
      clientSecret: 'gmail-client-secret',
      refreshToken: 'refresh-before-race',
      accessToken: 'expired-access',
      accessTokenExpiresAt: new Date(Date.now() - 60_000).toISOString(),
      emailAddress: 'support@example.com',
      scopes: [],
      replyDomain: 'example.com'
    }
    await clients.adminDb
      .update(channelConnections)
      .set({
        configEncrypted: encryptSecret({
          plaintext: JSON.stringify(expired),
          workspaceId,
          keyConfig
        })
      })
      .where(eq(channelConnections.id, row.id))

    const [expiredRow] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.id, row.id))
    if (!expiredRow) throw new Error('OAuth connection fixture missing')

    let refreshCalls = 0
    const refreshTokenImpl = (async () => {
      refreshCalls += 1
      await new Promise((resolve) => setTimeout(resolve, 20))
      return {
        accessToken: 'rotated-access',
        refreshToken: 'rotated-refresh',
        expiresAt: new Date(Date.now() + 3600_000)
      }
    }) as never

    const resolved = await Promise.all(
      Array.from({ length: 4 }, () =>
        resolveUsableEmailConnectionConfig({
          dbClients: clients,
          keyConfig,
          row: expiredRow,
          refreshTokenImpl
        })
      )
    )
    expect(refreshCalls).toBe(1)
    for (const config of resolved) {
      expect(config.provider).toBe('email_imap_smtp')
      if (config.provider === 'email_imap_smtp')
        expect(config.smtpAccessToken).toBe('rotated-access')
    }
    const [finalRow] = await clients.adminDb
      .select()
      .from(channelConnections)
      .where(eq(channelConnections.id, row.id))
    const finalConfig = JSON.parse(
      decryptSecret({ ciphertext: finalRow?.configEncrypted ?? '', workspaceId, keyConfig })
    ) as Record<string, unknown>
    expect(finalConfig.refreshToken).toBe('rotated-refresh')
  })
})
