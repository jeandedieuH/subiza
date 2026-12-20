import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  buildEmailOAuthAuthorizationUrl,
  type EmailOAuthConnectionConfig,
  exchangeEmailOAuthCode
} from '@subiza/channels'
import { channelConnections, type DbClients, withWorkspace } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'

type EmailOAuthProvider = 'gmail' | 'microsoft'

interface EmailOAuthState {
  provider: EmailOAuthProvider
  workspaceId: string
  userId: string
  nonce: string
  exp: number
}

function base64url(input: Buffer | string) {
  return Buffer.from(input).toString('base64url')
}

export function signEmailOAuthState(secret: string, payload: EmailOAuthState) {
  const encoded = base64url(JSON.stringify(payload))
  return `${encoded}.${createHmac('sha256', secret).update(encoded).digest('base64url')}`
}

export function verifyEmailOAuthState(secret: string, token: string): EmailOAuthState | null {
  const [encoded, mac] = token.split('.')
  if (!encoded || !mac) return null
  const expected = createHmac('sha256', secret).update(encoded).digest('base64url')
  const presented = Buffer.from(mac)
  const expectedBuffer = Buffer.from(expected)
  if (presented.length !== expectedBuffer.length || !timingSafeEqual(presented, expectedBuffer))
    return null
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as EmailOAuthState
    return parsed.exp > Math.floor(Date.now() / 1000) ? parsed : null
  } catch {
    return null
  }
}

function decodeJwtPayload(token: string | undefined): Record<string, unknown> {
  const part = token?.split('.')[1]
  if (!part) return {}
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>
  } catch {
    return {}
  }
}

function channelProvider(provider: EmailOAuthProvider) {
  return provider === 'gmail' ? 'email_oauth_gmail' : 'email_oauth_microsoft'
}

function redirectUri(env: AppEnv, provider: EmailOAuthProvider) {
  return `${env.APP_URL.replace(/\/+$/, '')}/api/v1/channels/email/oauth/${provider}/callback`
}

function platformUrl(
  env: AppEnv,
  provider: EmailOAuthProvider,
  status: 'connected' | 'error',
  detail?: string
) {
  const url = new URL('/channels', env.PLATFORM_URL)
  url.searchParams.set('emailOauth', status)
  url.searchParams.set('provider', provider)
  if (detail) url.searchParams.set('detail', detail.slice(0, 160))
  return url.toString()
}

function oauthClient(env: AppEnv, provider: EmailOAuthProvider) {
  if (provider === 'gmail') {
    return env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET
      ? { clientId: env.GMAIL_CLIENT_ID, clientSecret: env.GMAIL_CLIENT_SECRET }
      : null
  }
  return env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET
    ? { clientId: env.MICROSOFT_CLIENT_ID, clientSecret: env.MICROSOFT_CLIENT_SECRET }
    : null
}

/** Browser start/callback endpoints for Gmail and Microsoft mailbox OAuth. */
export function createEmailOAuthModule({
  dbClients,
  authPlugin,
  keyConfig,
  env,
  exchangeCodeImpl = exchangeEmailOAuthCode
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  env: AppEnv
  exchangeCodeImpl?: typeof exchangeEmailOAuthCode
}) {
  const authed = new Elysia({
    name: 'module:channels:email-oauth-start',
    prefix: '/api/v1/workspaces'
  })
    .use(authPlugin)
    .get(
      '/:workspaceId/channels/email/oauth/:provider/start',
      {
        requireAuth: true,
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          provider: z.enum(['gmail', 'microsoft'])
        })
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin',
          resource: 'channels',
          env
        })
        if (!access) return status(403, { error: 'Admin role required' })
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: params.workspaceId,
            env,
            feature: 'emailChannel'
          }))
        ) {
          return status(403, { error: featureError('emailChannel') })
        }
        const client = oauthClient(env, params.provider)
        if (!client) return status(422, { error: `${params.provider} OAuth is not configured` })
        const state = signEmailOAuthState(env.BETTER_AUTH_SECRET, {
          provider: params.provider,
          workspaceId: params.workspaceId,
          userId: user.id,
          nonce: randomBytes(12).toString('base64url'),
          exp: Math.floor(Date.now() / 1000) + 600
        })
        const url = buildEmailOAuthAuthorizationUrl({
          provider: channelProvider(params.provider),
          clientId: client.clientId,
          redirectUri: redirectUri(env, params.provider),
          state,
          tenantId: env.MICROSOFT_TENANT_ID ?? 'common'
        })
        return new Response(null, { status: 302, headers: { location: url } })
      }
    )

  const callback = new Elysia({ name: 'module:channels:email-oauth-callback' }).get(
    '/api/v1/channels/email/oauth/:provider/callback',
    {
      params: z.object({ provider: z.enum(['gmail', 'microsoft']) }),
      query: z.object({
        code: z.string().optional(),
        state: z.string().optional(),
        error: z.string().optional()
      })
    },
    async ({ params, query }) => {
      const fail = (detail: string) =>
        new Response(null, {
          status: 302,
          headers: { location: platformUrl(env, params.provider, 'error', detail) }
        })
      if (query.error) return fail(query.error)
      if (!query.code || !query.state) return fail('Missing OAuth code or state')
      const state = verifyEmailOAuthState(env.BETTER_AUTH_SECRET, query.state)
      if (!state || state.provider !== params.provider)
        return fail('Invalid or expired OAuth state')
      const access = await requireWorkspaceAccess({
        db: dbClients.appDb,
        workspaceId: state.workspaceId,
        userId: state.userId,
        requiredRole: 'admin',
        resource: 'channels',
        env
      })
      if (!access) return fail('Admin workspace access is required')
      if (
        !(await workspaceHasFeature({
          dbClients,
          workspaceId: state.workspaceId,
          env,
          feature: 'emailChannel'
        }))
      ) {
        return fail(featureError('emailChannel'))
      }
      const client = oauthClient(env, params.provider)
      if (!client) return fail(`${params.provider} OAuth is not configured`)
      try {
        const token = await exchangeCodeImpl({
          provider: channelProvider(params.provider),
          clientId: client.clientId,
          clientSecret: client.clientSecret,
          tenantId: env.MICROSOFT_TENANT_ID ?? 'common',
          redirectUri: redirectUri(env, params.provider),
          code: query.code
        })
        const claims = decodeJwtPayload(token.idToken)
        const emailAddress = String(
          params.provider === 'gmail'
            ? (claims.email ?? '')
            : (claims.preferred_username ?? claims.email ?? '')
        )
        if (!emailAddress.includes('@')) return fail('Provider did not return a mailbox address')
        const scopes = (token.scope ?? '').split(' ').filter(Boolean)
        const config: EmailOAuthConnectionConfig = {
          provider: params.provider === 'gmail' ? 'email_oauth_gmail' : 'email_oauth_microsoft',
          clientId: client.clientId,
          clientSecret: client.clientSecret,
          ...(params.provider === 'microsoft'
            ? { tenantId: env.MICROSOFT_TENANT_ID ?? 'common' }
            : {}),
          refreshToken: token.refreshToken ?? '',
          accessToken: token.accessToken,
          accessTokenExpiresAt: token.expiresAt.toISOString(),
          emailAddress,
          ...(typeof claims.name === 'string' ? { fromName: claims.name } : {}),
          scopes,
          replyDomain: emailAddress.split('@')[1] ?? 'localhost'
        }
        if (!config.refreshToken) return fail('Provider did not return a refresh token')
        await withWorkspace({ db: dbClients.appDb, workspaceId: state.workspaceId }, async (tx) => {
          await tx.insert(channelConnections).values({
            workspaceId: state.workspaceId,
            provider: config.provider,
            name: `${params.provider === 'gmail' ? 'Gmail' : 'Microsoft'} — ${emailAddress}`,
            configEncrypted: encryptSecret({
              plaintext: JSON.stringify(config),
              workspaceId: state.workspaceId,
              keyConfig
            }),
            status: 'active'
          })
        })
        return new Response(null, {
          status: 302,
          headers: { location: platformUrl(env, params.provider, 'connected') }
        })
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  )

  return new Elysia({ name: 'module:channels:email-oauth' }).use(authed).use(callback)
}
