import { createHmac, randomBytes } from 'node:crypto'
import type { ssoProviders as ssoProvidersTable } from '@subiza/db'
import type { SsoDiscoverResponseDto, SsoProviderDto } from '@subiza/shared'
import { type EnterprisePluginContext, requireEnterpriseWorkspaceRole } from '../types'
import { signSsoState, verifySsoState } from './state'

export { signSsoState, verifySsoState }

function mapProviderRow(
  toPublicId: EnterprisePluginContext['deps']['shared']['toPublicId'],
  row: typeof ssoProvidersTable.$inferSelect,
  appUrl: string
): SsoProviderDto {
  const publicId = toPublicId('ssoProvider', row.id)
  const callbackPath =
    row.providerType === 'saml'
      ? `/api/v1/auth/sso/callback/saml/${publicId}`
      : `/api/v1/auth/sso/callback/oidc/${publicId}`
  return {
    id: publicId,
    workspaceId: toPublicId('workspace', row.workspaceId),
    providerType: row.providerType as 'saml' | 'oidc',
    domain: row.domain,
    issuer: row.issuer,
    metadataXmlOrUrl: row.metadataXmlOrUrl ?? null,
    clientId: row.clientId ?? null,
    hasClientSecret: Boolean(row.clientSecretEncrypted),
    defaultRole: row.defaultRole as 'admin' | 'agent' | 'viewer',
    enabled: row.enabled,
    callbackUrl: `${appUrl.replace(/\/$/, '')}${callbackPath}`,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function discoverSsoByEmail({
  ctx,
  email
}: {
  ctx: EnterprisePluginContext
  email: string
}): Promise<SsoDiscoverResponseDto> {
  const { sql } = ctx.deps.db
  const { toPublicId } = ctx.deps.shared
  const atIndex = email.lastIndexOf('@')
  if (atIndex === -1) {
    return {
      ssoEnabled: false,
      providerId: null,
      providerType: null,
      workspaceSlug: null,
      authorizeUrl: null
    }
  }
  const domain = email
    .slice(atIndex + 1)
    .trim()
    .toLowerCase()
  const res = await ctx.dbClients.appDb.execute(
    sql`SELECT * FROM subiza_find_sso_provider_by_domain(${domain})`
  )
  const row = res.rows[0] as
    | {
        id: string
        workspace_id: string
        workspace_slug: string
        provider_type: 'saml' | 'oidc'
        domain: string
        issuer: string
        enabled: boolean
      }
    | undefined

  if (!row?.enabled) {
    return {
      ssoEnabled: false,
      providerId: null,
      providerType: null,
      workspaceSlug: null,
      authorizeUrl: null
    }
  }

  const publicId = toPublicId('ssoProvider', row.id)
  const baseUrl = ctx.env.APP_URL.replace(/\/$/, '')
  return {
    ssoEnabled: true,
    providerId: publicId,
    providerType: row.provider_type,
    workspaceSlug: row.workspace_slug,
    authorizeUrl: `${baseUrl}/api/v1/auth/sso/authorize/${publicId}?email=${encodeURIComponent(email)}`
  }
}

async function provisionSsoUserAndSession({
  ctx,
  workspaceId,
  defaultRole,
  email,
  name,
  providerId,
  ipAddress,
  userAgent
}: {
  ctx: EnterprisePluginContext
  workspaceId: string
  defaultRole: string
  email: string
  name: string
  providerId: string
  ipAddress: string | null
  userAgent: string | null
}) {
  const { and, auditLogs, eq, sessions, users, workspaceMembers } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared
  const normalizedEmail = email.trim().toLowerCase()
  const displayName = name.trim() || normalizedEmail.split('@')[0] || 'SSO User'
  const sessionToken = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

  await ctx.dbClients.adminDb.transaction(async (tx) => {
    let [existingUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1)

    if (!existingUser) {
      const userId = generateUuidV7()
      const [inserted] = await tx
        .insert(users)
        .values({
          id: userId,
          email: normalizedEmail,
          name: displayName,
          emailVerified: true
        })
        .returning({ id: users.id })
      existingUser = inserted
    }
    if (!existingUser) throw new Error('Failed to JIT provision SSO user')

    const [membership] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, existingUser.id)
        )
      )
      .limit(1)

    if (!membership) {
      await tx.insert(workspaceMembers).values({
        id: generateUuidV7(),
        workspaceId,
        userId: existingUser.id,
        role: defaultRole
      })
    }

    await tx.insert(sessions).values({
      id: generateUuidV7(),
      userId: existingUser.id,
      token: sessionToken,
      expiresAt,
      ipAddress,
      userAgent
    })

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: existingUser.id,
      action: 'ee.sso.login',
      targetType: 'sso_provider',
      targetId: providerId,
      metadataJson: { email: normalizedEmail }
    })
  })

  const sig = createHmac('sha256', ctx.env.BETTER_AUTH_SECRET).update(sessionToken).digest('base64')
  const signedValue = encodeURIComponent(`${sessionToken}.${sig}`)
  const isProd = ctx.env.NODE_ENV === 'production'
  const cookieName = isProd ? '__Secure-better-auth.session_token' : 'better-auth.session_token'
  const cookieParts = [
    `${cookieName}=${signedValue}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${7 * 24 * 60 * 60}`,
    ...(isProd ? ['Secure'] : [])
  ]

  return {
    cookieHeader: cookieParts.join('; '),
    sessionToken
  }
}

function extractSamlEmailFromXml(
  samlResponseBase64: string
): { email: string; name?: string } | null {
  try {
    const xml = Buffer.from(samlResponseBase64, 'base64').toString('utf8')
    const emailMatch =
      /<(?:saml2?:)?NameID[^>]*>([^<]+@[^<]+)<\/(?:saml2?:)?NameID>/i.exec(xml) ??
      /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/.exec(xml)
    if (!emailMatch?.[1]) return null
    const nameMatch = /Name="displayName"[^>]*>\s*<(?:saml2?:)?AttributeValue[^>]*>([^<]+)</i.exec(
      xml
    )
    return {
      email: emailMatch[1].trim(),
      ...(nameMatch?.[1] ? { name: nameMatch[1].trim() } : {})
    }
  } catch {
    return null
  }
}

export function createEnterpriseSsoModule(ctx: EnterprisePluginContext) {
  const { dbClients, authPlugin, keyConfig, env, deps } = ctx
  const { Elysia, z, encryptSecret } = deps
  const { and, asc, auditLogs, eq, ssoProviders, withWorkspace } = deps.db
  const {
    flexibleIdSchema,
    generateUuidV7,
    ssoDiscoverInputSchema,
    toPublicId,
    upsertSsoProviderInputSchema
  } = deps.shared

  const wsParams = z.object({ workspaceId: flexibleIdSchema('workspace') })
  const providerParams = z.object({
    workspaceId: flexibleIdSchema('workspace'),
    providerId: flexibleIdSchema('ssoProvider')
  })
  const publicProviderParams = z.object({
    providerId: flexibleIdSchema('ssoProvider')
  })

  const workspaceSsoRoutes = new Elysia({
    name: 'ee:sso-workspace',
    prefix: '/api/v1/workspaces/:workspaceId/ee/sso'
  })
    .use(authPlugin)
    .get('/providers', { params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'admin'
      })
      if (!access) return status(403, { error: 'Admin role required' })

      const rows = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        (tx) =>
          tx
            .select()
            .from(ssoProviders)
            .where(eq(ssoProviders.workspaceId, params.workspaceId))
            .orderBy(asc(ssoProviders.domain))
      )
      return { providers: rows.map((row) => mapProviderRow(toPublicId, row, env.APP_URL)) }
    })
    .post(
      '/providers',
      { params: wsParams, body: upsertSsoProviderInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        const secretEncrypted = body.clientSecret
          ? encryptSecret({
              plaintext: body.clientSecret,
              workspaceId: params.workspaceId,
              keyConfig
            })
          : null

        try {
          const provider = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const id = generateUuidV7()
              const [row] = await tx
                .insert(ssoProviders)
                .values({
                  id,
                  workspaceId: params.workspaceId,
                  providerType: body.providerType,
                  domain: body.domain.toLowerCase(),
                  issuer: body.issuer,
                  metadataXmlOrUrl: body.metadataXmlOrUrl ?? null,
                  clientId: body.clientId ?? null,
                  clientSecretEncrypted: secretEncrypted,
                  defaultRole: body.defaultRole,
                  enabled: body.enabled
                })
                .returning()
              if (!row) return null

              await tx.insert(auditLogs).values({
                id: generateUuidV7(),
                workspaceId: params.workspaceId,
                actorUserId: user.id,
                action: 'ee.sso_provider.created',
                targetType: 'sso_provider',
                targetId: id,
                metadataJson: { domain: body.domain, providerType: body.providerType }
              })
              return mapProviderRow(toPublicId, row, env.APP_URL)
            }
          )
          return { provider }
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error)
          if (msg.includes('unique') || msg.includes('duplicate')) {
            return status(409, { error: 'An SSO provider for this domain already exists' })
          }
          throw error
        }
      }
    )
    .patch(
      '/providers/:providerId',
      { params: providerParams, body: upsertSsoProviderInputSchema.partial() },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        const secretEncrypted =
          body.clientSecret !== undefined
            ? body.clientSecret
              ? encryptSecret({
                  plaintext: body.clientSecret,
                  workspaceId: params.workspaceId,
                  keyConfig
                })
              : null
            : undefined

        const updated = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const [row] = await tx
              .update(ssoProviders)
              .set({
                ...(body.providerType !== undefined ? { providerType: body.providerType } : {}),
                ...(body.domain !== undefined ? { domain: body.domain.toLowerCase() } : {}),
                ...(body.issuer !== undefined ? { issuer: body.issuer } : {}),
                ...(body.metadataXmlOrUrl !== undefined
                  ? { metadataXmlOrUrl: body.metadataXmlOrUrl }
                  : {}),
                ...(body.clientId !== undefined ? { clientId: body.clientId } : {}),
                ...(secretEncrypted !== undefined
                  ? { clientSecretEncrypted: secretEncrypted }
                  : {}),
                ...(body.defaultRole !== undefined ? { defaultRole: body.defaultRole } : {}),
                ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
                updatedAt: new Date()
              })
              .where(
                and(
                  eq(ssoProviders.workspaceId, params.workspaceId),
                  eq(ssoProviders.id, params.providerId)
                )
              )
              .returning()
            return row ? mapProviderRow(toPublicId, row, env.APP_URL) : null
          }
        )
        if (!updated) return status(404, { error: 'SSO provider not found' })
        return { provider: updated }
      }
    )
    .delete('/providers/:providerId', { params: providerParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      const access = await requireEnterpriseWorkspaceRole({
        ctx,
        workspaceId: params.workspaceId,
        userId: user.id,
        requiredRole: 'admin'
      })
      if (!access) return status(403, { error: 'Admin role required' })

      const deleted = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        async (tx) => {
          const [row] = await tx
            .delete(ssoProviders)
            .where(
              and(
                eq(ssoProviders.workspaceId, params.workspaceId),
                eq(ssoProviders.id, params.providerId)
              )
            )
            .returning({ id: ssoProviders.id })
          return row ?? null
        }
      )
      if (!deleted) return status(404, { error: 'SSO provider not found' })
      return { deleted: true }
    })

  const publicSsoRoutes = new Elysia({
    name: 'ee:sso-public',
    prefix: '/api/v1/auth/sso'
  })
    .post('/discover', { body: ssoDiscoverInputSchema }, async ({ body }) => {
      return discoverSsoByEmail({ ctx, email: body.email })
    })
    .get(
      '/authorize/:providerId',
      {
        params: publicProviderParams,
        query: z.object({ email: z.string().optional() })
      },
      async ({ params, query, status }) => {
        const [provider] = await dbClients.adminDb
          .select()
          .from(ssoProviders)
          .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
          .limit(1)

        if (!provider) return status(404, { error: 'SSO provider not found or disabled' })

        const state = signSsoState(
          {
            providerId: provider.id,
            workspaceId: provider.workspaceId,
            exp: Date.now() + 10 * 60 * 1000
          },
          env.BETTER_AUTH_SECRET
        )
        const publicId = toPublicId('ssoProvider', provider.id)
        const base = env.APP_URL.replace(/\/$/, '')

        if (provider.providerType === 'oidc') {
          const authUrl = new URL(`${provider.issuer.replace(/\/$/, '')}/authorize`)
          if (provider.clientId) authUrl.searchParams.set('client_id', provider.clientId)
          authUrl.searchParams.set('response_type', 'code')
          authUrl.searchParams.set('scope', 'openid email profile')
          authUrl.searchParams.set(
            'redirect_uri',
            `${base}/api/v1/auth/sso/callback/oidc/${publicId}`
          )
          authUrl.searchParams.set('state', state)
          if (query.email) authUrl.searchParams.set('login_hint', query.email)
          return Response.redirect(authUrl.toString(), 302)
        }

        const samlUrl = new URL(
          provider.metadataXmlOrUrl && /^https?:\/\//i.test(provider.metadataXmlOrUrl)
            ? provider.metadataXmlOrUrl
            : provider.issuer
        )
        samlUrl.searchParams.set('RelayState', state)
        return Response.redirect(samlUrl.toString(), 302)
      }
    )
    .get(
      '/callback/oidc/:providerId',
      {
        params: publicProviderParams,
        query: z.object({
          code: z.string().min(1),
          state: z.string().min(1),
          email: z.string().email().optional(),
          name: z.string().optional()
        })
      },
      async ({ params, query, request, status }) => {
        const verifiedState = verifySsoState<{
          providerId: string
          workspaceId: string
          exp: number
        }>(query.state, env.BETTER_AUTH_SECRET)
        if (
          !verifiedState ||
          verifiedState.exp < Date.now() ||
          verifiedState.providerId !== params.providerId
        ) {
          return status(400, { error: 'Invalid or expired SSO state' })
        }

        const [provider] = await dbClients.adminDb
          .select()
          .from(ssoProviders)
          .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
          .limit(1)
        if (!provider) return status(404, { error: 'SSO provider not found' })

        let userEmail = query.email
        let userName = query.name ?? ''
        if (!userEmail) {
          try {
            const publicId = toPublicId('ssoProvider', provider.id)
            const tokenRes = await fetch(`${provider.issuer.replace(/\/$/, '')}/token`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: query.code,
                redirect_uri: `${env.APP_URL.replace(/\/$/, '')}/api/v1/auth/sso/callback/oidc/${publicId}`,
                ...(provider.clientId ? { client_id: provider.clientId } : {})
              })
            })
            if (tokenRes.ok) {
              const tokens = (await tokenRes.json()) as { access_token?: string }
              if (tokens.access_token) {
                const infoRes = await fetch(`${provider.issuer.replace(/\/$/, '')}/userinfo`, {
                  headers: { Authorization: `Bearer ${tokens.access_token}` }
                })
                if (infoRes.ok) {
                  const info = (await infoRes.json()) as { email?: string; name?: string }
                  userEmail = info.email
                  userName = info.name ?? ''
                }
              }
            }
          } catch {
            // Fall through to domain check below
          }
        }

        if (!userEmail?.toLowerCase().endsWith(`@${provider.domain.toLowerCase()}`)) {
          return status(403, { error: 'SSO identity email does not match workspace SSO domain' })
        }

        const { cookieHeader } = await provisionSsoUserAndSession({
          ctx,
          workspaceId: provider.workspaceId,
          defaultRole: provider.defaultRole,
          email: userEmail,
          name: userName,
          providerId: provider.id,
          ipAddress: request.headers.get('x-forwarded-for'),
          userAgent: request.headers.get('user-agent')
        })

        return new Response(null, {
          status: 302,
          headers: {
            Location: `${env.PLATFORM_URL.replace(/\/$/, '')}/`,
            'Set-Cookie': cookieHeader
          }
        })
      }
    )
    .post(
      '/callback/saml/:providerId',
      {
        params: publicProviderParams,
        body: z.object({
          SAMLResponse: z.string().min(1),
          RelayState: z.string().min(1)
        })
      },
      async ({ params, body, request, status }) => {
        const verifiedState = verifySsoState<{
          providerId: string
          workspaceId: string
          exp: number
        }>(body.RelayState, env.BETTER_AUTH_SECRET)
        if (
          !verifiedState ||
          verifiedState.exp < Date.now() ||
          verifiedState.providerId !== params.providerId
        ) {
          return status(400, { error: 'Invalid or expired SAML RelayState' })
        }

        const [provider] = await dbClients.adminDb
          .select()
          .from(ssoProviders)
          .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
          .limit(1)
        if (!provider) return status(404, { error: 'SSO provider not found' })

        const extracted = extractSamlEmailFromXml(body.SAMLResponse)
        if (!extracted?.email.toLowerCase().endsWith(`@${provider.domain.toLowerCase()}`)) {
          return status(403, { error: 'SAML assertion email does not match workspace SSO domain' })
        }

        const { cookieHeader } = await provisionSsoUserAndSession({
          ctx,
          workspaceId: provider.workspaceId,
          defaultRole: provider.defaultRole,
          email: extracted.email,
          name: extracted.name ?? '',
          providerId: provider.id,
          ipAddress: request.headers.get('x-forwarded-for'),
          userAgent: request.headers.get('user-agent')
        })

        return new Response(null, {
          status: 302,
          headers: {
            Location: `${env.PLATFORM_URL.replace(/\/$/, '')}/`,
            'Set-Cookie': cookieHeader
          }
        })
      }
    )

  return new Elysia({ name: 'ee:sso' }).use(workspaceSsoRoutes).use(publicSsoRoutes)
}
