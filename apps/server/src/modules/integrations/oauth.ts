import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { decryptSecret, encryptSecret, type KeyRingConfig, safeOutboundFetch } from '@subiza/auth'
import { and, channelConnections, type DbClients, eq, withWorkspace } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'

type OAuthProvider = 'slack' | 'linear' | 'github'

interface OAuthState {
  provider: OAuthProvider
  workspaceId: string
  userId: string
  nonce: string
  exp: number
}

const stateSchema = z.object({
  provider: z.enum(['slack', 'linear', 'github']),
  workspaceId: z.string().uuid(),
  userId: z.string().uuid(),
  nonce: z.string().min(8),
  exp: z.number()
})

function signState(secret: string, state: OAuthState) {
  const body = Buffer.from(JSON.stringify(state), 'utf8').toString('base64url')
  const sig = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function signIntegrationOAuthState(secret: string, state: OAuthState) {
  return signState(secret, state)
}

export function verifyIntegrationOAuthState(secret: string, token: string): OAuthState | null {
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const parsed = stateSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')))
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null
    return parsed
  } catch {
    return null
  }
}

function integrationCallbackUrl(env: AppEnv, provider: OAuthProvider) {
  return `${env.APP_URL.replace(/\/+$/, '')}/api/v1/integrations/oauth/${provider}/callback`
}

function platformResultUrl(
  env: AppEnv,
  provider: OAuthProvider,
  result: 'connected' | 'error',
  detail?: string
) {
  const url = new URL('/integrations', env.PLATFORM_URL)
  url.searchParams.set('oauth', provider)
  url.searchParams.set('result', result)
  if (detail) url.searchParams.set('detail', detail.slice(0, 180))
  return url.toString()
}

function oauthCredentials(env: AppEnv, provider: OAuthProvider) {
  if (provider === 'slack') {
    return env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET
      ? { clientId: env.SLACK_CLIENT_ID, clientSecret: env.SLACK_CLIENT_SECRET }
      : null
  }
  if (provider === 'linear') {
    return env.LINEAR_CLIENT_ID && env.LINEAR_CLIENT_SECRET
      ? { clientId: env.LINEAR_CLIENT_ID, clientSecret: env.LINEAR_CLIENT_SECRET }
      : null
  }
  return env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
    : null
}

async function oauthFetch(...args: Parameters<typeof safeOutboundFetch>): Promise<Response> {
  const result = await safeOutboundFetch(...args)
  return result.response
}

function authorizationUrl(env: AppEnv, provider: OAuthProvider, state: string) {
  const credentials = oauthCredentials(env, provider)
  if (!credentials) return null
  const redirectUri = integrationCallbackUrl(env, provider)
  if (provider === 'slack') {
    const params = new URLSearchParams({
      client_id: credentials.clientId,
      scope: 'chat:write,channels:read,groups:read,im:read,mpim:read,users:read',
      redirect_uri: redirectUri,
      state
    })
    return `https://slack.com/oauth/v2/authorize?${params}`
  }
  if (provider === 'linear') {
    const params = new URLSearchParams({
      client_id: credentials.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'read,write',
      state
    })
    return `https://linear.app/oauth/authorize?${params}`
  }
  const params = new URLSearchParams({
    client_id: credentials.clientId,
    redirect_uri: redirectUri,
    scope: 'repo read:user',
    state
  })
  return `https://github.com/login/oauth/authorize?${params}`
}

async function exchangeCode({
  env,
  provider,
  code
}: {
  env: AppEnv
  provider: OAuthProvider
  code: string
}) {
  const credentials = oauthCredentials(env, provider)
  if (!credentials) throw new Error(`${provider} OAuth is not configured`)
  const redirectUri = integrationCallbackUrl(env, provider)
  if (provider === 'slack') {
    const body = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      redirect_uri: redirectUri
    })
    const res = await oauthFetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      allowlist: env.SUBIZA_SSRF_ALLOWLIST
    })
    const json = (await res.json()) as {
      ok?: boolean
      error?: string
      access_token?: string
      team?: { id?: string; name?: string }
    }
    if (!res.ok || !json.ok || !json.access_token)
      throw new Error(json.error ?? 'Slack OAuth failed')
    return {
      name: json.team?.name ? `Slack — ${json.team.name}` : 'Slack',
      config: {
        botToken: json.access_token,
        signingSecret: env.SLACK_SIGNING_SECRET ?? env.SLACK_CLIENT_SECRET,
        teamId: json.team?.id,
        teamName: json.team?.name,
        oauthConnected: true,
        alertsOnly: false
      }
    }
  }

  if (provider === 'linear') {
    const body = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    })
    const res = await oauthFetch('https://api.linear.app/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      allowlist: env.SUBIZA_SSRF_ALLOWLIST
    })
    const json = (await res.json()) as { access_token?: string; error?: string }
    if (!res.ok || !json.access_token) throw new Error(json.error ?? 'Linear OAuth failed')
    const teamsRes = await oauthFetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${json.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'query { teams(first: 1) { nodes { id name } } }' }),
      allowlist: env.SUBIZA_SSRF_ALLOWLIST
    })
    const teamsJson = (await teamsRes.json()) as {
      data?: { teams?: { nodes?: Array<{ id: string; name: string }> } }
    }
    const team = teamsJson.data?.teams?.nodes?.[0]
    return {
      name: team?.name ? `Linear — ${team.name}` : 'Linear',
      config: {
        apiKey: json.access_token,
        teamId: team?.id,
        teamName: team?.name,
        oauthConnected: true
      }
    }
  }

  const res = await oauthFetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      code,
      redirect_uri: redirectUri
    }),
    allowlist: env.SUBIZA_SSRF_ALLOWLIST
  })
  const json = (await res.json()) as {
    access_token?: string
    error?: string
    error_description?: string
  }
  if (!res.ok || !json.access_token)
    throw new Error(json.error_description ?? json.error ?? 'GitHub OAuth failed')
  const userRes = await oauthFetch('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${json.access_token}`,
      accept: 'application/vnd.github+json'
    },
    allowlist: env.SUBIZA_SSRF_ALLOWLIST
  })
  const user = (await userRes.json()) as { login?: string }
  return {
    name: user.login ? `GitHub — ${user.login}` : 'GitHub',
    config: { token: json.access_token, owner: user.login, oauthConnected: true }
  }
}

async function decryptConfig(
  row: typeof channelConnections.$inferSelect,
  keyConfig: KeyRingConfig
) {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as Record<string, unknown>
}

async function listSlackChannels({
  botToken,
  allowlist
}: {
  botToken: string
  allowlist?: string | undefined
}) {
  const res = await oauthFetch(
    'https://slack.com/api/conversations.list?types=public_channel,private_channel&limit=200',
    {
      headers: { authorization: `Bearer ${botToken}` },
      allowlist
    }
  )
  const json = (await res.json()) as {
    ok?: boolean
    error?: string
    channels?: Array<{ id: string; name: string; is_private?: boolean }>
  }
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'Could not list Slack channels')
  return (json.channels ?? []).map((channel) => ({
    id: channel.id,
    name: channel.name,
    private: Boolean(channel.is_private)
  }))
}

/** OAuth browser flow plus post-connect integration configuration endpoints. */
export function createIntegrationOAuthModule({
  dbClients,
  authPlugin,
  keyConfig,
  env,
  exchangeCodeImpl = exchangeCode,
  listSlackChannelsImpl = listSlackChannels
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  env: AppEnv
  exchangeCodeImpl?: typeof exchangeCode
  listSlackChannelsImpl?: typeof listSlackChannels
}) {
  const workspaceParams = z.object({ workspaceId: flexibleIdSchema('workspace') })
  const connectionParams = z.object({
    workspaceId: flexibleIdSchema('workspace'),
    connectionId: z.string().trim().min(1)
  })

  const authed = new Elysia({
    name: 'module:integrations:oauth-authed',
    prefix: '/api/v1/workspaces'
  })
    .use(authPlugin)
    .get(
      '/:workspaceId/integrations/oauth/:provider/start',
      {
        requireAuth: true,
        params: workspaceParams.extend({ provider: z.enum(['slack', 'linear', 'github']) })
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
            feature: 'integrations'
          }))
        ) {
          return status(403, { error: featureError('integrations') })
        }
        const state = signIntegrationOAuthState(env.BETTER_AUTH_SECRET, {
          provider: params.provider,
          workspaceId: params.workspaceId,
          userId: user.id,
          nonce: randomBytes(12).toString('base64url'),
          exp: Math.floor(Date.now() / 1000) + 600
        })
        const url = authorizationUrl(env, params.provider, state)
        if (!url) return status(422, { error: `${params.provider} OAuth is not configured` })
        return new Response(null, { status: 302, headers: { location: url } })
      }
    )
    .get(
      '/:workspaceId/integrations/:connectionId/slack-channels',
      { requireAuth: true, params: connectionParams },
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
            feature: 'integrations'
          }))
        ) {
          return status(403, { error: featureError('integrations') })
        }
        const connectionId =
          safeParsePublicId('channelConnection', params.connectionId) ?? params.connectionId
        const [row] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          (tx) =>
            tx
              .select()
              .from(channelConnections)
              .where(
                and(
                  eq(channelConnections.workspaceId, params.workspaceId),
                  eq(channelConnections.id, connectionId),
                  eq(channelConnections.provider, 'slack')
                )
              )
              .limit(1)
        )
        if (!row) return status(404, { error: 'Slack connection not found' })
        const config = await decryptConfig(row, keyConfig)
        try {
          const channels = await listSlackChannelsImpl({
            botToken: String(config.botToken ?? ''),
            allowlist: env.SUBIZA_SSRF_ALLOWLIST
          })
          return { channels }
        } catch (error) {
          return status(502, {
            error: error instanceof Error ? error.message : 'Could not list Slack channels'
          })
        }
      }
    )
    .patch(
      '/:workspaceId/integrations/:connectionId/config',
      {
        requireAuth: true,
        params: connectionParams,
        body: z.object({
          name: z.string().trim().min(1).max(120).optional(),
          defaultChannel: z.string().trim().min(1).max(120).optional(),
          alertsOnly: z.boolean().optional(),
          owner: z.string().trim().min(1).max(120).optional(),
          repo: z.string().trim().min(1).max(160).optional(),
          teamId: z.string().trim().min(1).max(160).optional()
        })
      },
      async ({ params, body, user, status }) => {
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
            feature: 'integrations'
          }))
        ) {
          return status(403, { error: featureError('integrations') })
        }
        const connectionId =
          safeParsePublicId('channelConnection', params.connectionId) ?? params.connectionId
        const updated = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const [row] = await tx
              .select()
              .from(channelConnections)
              .where(
                and(
                  eq(channelConnections.workspaceId, params.workspaceId),
                  eq(channelConnections.id, connectionId)
                )
              )
              .limit(1)
            if (!row) return null
            const config = await decryptConfig(row, keyConfig)
            const next = { ...config }
            for (const key of [
              'defaultChannel',
              'alertsOnly',
              'owner',
              'repo',
              'teamId'
            ] as const) {
              if (body[key] !== undefined) next[key] = body[key]
            }
            const [saved] = await tx
              .update(channelConnections)
              .set({
                ...(body.name ? { name: body.name } : {}),
                configEncrypted: encryptSecret({
                  plaintext: JSON.stringify(next),
                  workspaceId: params.workspaceId,
                  keyConfig
                }),
                updatedAt: new Date()
              })
              .where(eq(channelConnections.id, row.id))
              .returning()
            return saved ? { row: saved, config: next } : null
          }
        )
        if (!updated) return status(404, { error: 'Connection not found' })
        return { ok: true }
      }
    )

  const callback = new Elysia({ name: 'module:integrations:oauth-callback' }).get(
    '/api/v1/integrations/oauth/:provider/callback',
    {
      params: z.object({ provider: z.enum(['slack', 'linear', 'github']) }),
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
          headers: { location: platformResultUrl(env, params.provider, 'error', detail) }
        })
      if (query.error) return fail(query.error)
      if (!query.code || !query.state) return fail('Missing OAuth code or state')
      const state = verifyIntegrationOAuthState(env.BETTER_AUTH_SECRET, query.state)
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
          feature: 'integrations'
        }))
      ) {
        return fail(featureError('integrations'))
      }
      try {
        const result = await exchangeCodeImpl({ env, provider: params.provider, code: query.code })
        if (params.provider === 'slack') {
          // Slack signing secrets belong to the app rather than the OAuth token response.
          // Persist the configured app secret alongside the workspace token so inbound webhooks
          // use exactly the same verification path as manually connected Slack workspaces.
          if (!env.SLACK_SIGNING_SECRET) {
            return fail('SLACK_SIGNING_SECRET is required for Slack webhook verification')
          }
          result.config.signingSecret = env.SLACK_SIGNING_SECRET
        }
        await withWorkspace({ db: dbClients.appDb, workspaceId: state.workspaceId }, async (tx) => {
          await tx.insert(channelConnections).values({
            workspaceId: state.workspaceId,
            provider: params.provider,
            name: result.name,
            configEncrypted: encryptSecret({
              plaintext: JSON.stringify(result.config),
              workspaceId: state.workspaceId,
              keyConfig
            }),
            status: 'active'
          })
        })
        return new Response(null, {
          status: 302,
          headers: { location: platformResultUrl(env, params.provider, 'connected') }
        })
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  )

  return new Elysia({ name: 'module:integrations:oauth' }).use(authed).use(callback)
}
