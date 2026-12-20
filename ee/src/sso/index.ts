import { createHash, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto'
import { resolveTxt } from 'node:dns/promises'
import type { ssoProviders as ssoProvidersTable } from '@subiza/db'
import type { SsoDiscoverResponseDto, SsoProviderDto } from '@subiza/shared'
import {
  type EnterprisePluginContext,
  requireEnterprisePlan,
  requireEnterpriseWorkspaceRole
} from '../types'
import {
  buildSamlAuthnRequestParam,
  buildSamlSpMetadataXml,
  extractCertificateFromMetadata,
  verifySamlResponse
} from './saml'
import { signSsoState, verifySsoState } from './state'

export { signSsoState, verifySsoState }

function mapProviderRow(
  toPublicId: EnterprisePluginContext['deps']['shared']['toPublicId'],
  row: typeof ssoProvidersTable.$inferSelect,
  appUrl: string
): SsoProviderDto {
  const publicId = toPublicId('ssoProvider', row.id)
  const baseUrl = appUrl.replace(/\/$/, '')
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
    hasIdpCertificate: Boolean(
      row.idpCertificatePem ?? extractCertificateFromMetadata(row.metadataXmlOrUrl)
    ),
    ssoUrl: row.ssoUrl ?? null,
    oidcAuthorizationEndpoint: row.oidcAuthorizationEndpoint ?? null,
    oidcTokenEndpoint: row.oidcTokenEndpoint ?? null,
    oidcUserinfoEndpoint: row.oidcUserinfoEndpoint ?? null,
    oidcJwksUri: row.oidcJwksUri ?? null,
    domainVerificationToken: row.domainVerificationToken ?? null,
    domainVerifiedAt: row.domainVerifiedAt ? row.domainVerifiedAt.toISOString() : null,
    clientId: row.clientId ?? null,
    hasClientSecret: Boolean(row.clientSecretEncrypted),
    defaultRole: row.defaultRole as 'admin' | 'agent' | 'viewer',
    enabled: row.enabled,
    callbackUrl: `${baseUrl}${callbackPath}`,
    metadataUrl:
      row.providerType === 'saml' ? `${baseUrl}/api/v1/auth/sso/metadata/${publicId}` : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

interface OidcEndpoints {
  authorizationEndpoint: string
  tokenEndpoint: string
  userinfoEndpoint: string | null
  jwksUri: string | null
}

async function resolveOidcEndpoints(
  provider: typeof ssoProvidersTable.$inferSelect
): Promise<OidcEndpoints> {
  if (provider.oidcAuthorizationEndpoint && provider.oidcTokenEndpoint && provider.oidcJwksUri) {
    return {
      authorizationEndpoint: provider.oidcAuthorizationEndpoint,
      tokenEndpoint: provider.oidcTokenEndpoint,
      userinfoEndpoint: provider.oidcUserinfoEndpoint ?? null,
      jwksUri: provider.oidcJwksUri
    }
  }
  const issuerBase = provider.issuer.replace(/\/$/, '')
  try {
    const res = await fetch(`${issuerBase}/.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(8_000)
    })
    if (res.ok) {
      const doc = (await res.json()) as {
        authorization_endpoint?: string
        token_endpoint?: string
        userinfo_endpoint?: string
        jwks_uri?: string
      }
      if (doc.authorization_endpoint && doc.token_endpoint) {
        return {
          authorizationEndpoint: provider.oidcAuthorizationEndpoint ?? doc.authorization_endpoint,
          tokenEndpoint: provider.oidcTokenEndpoint ?? doc.token_endpoint,
          userinfoEndpoint: provider.oidcUserinfoEndpoint ?? doc.userinfo_endpoint ?? null,
          jwksUri: provider.oidcJwksUri ?? doc.jwks_uri ?? null
        }
      }
    }
  } catch {
    // Fall back to explicit overrides or standard issuer suffixes below.
  }
  return {
    authorizationEndpoint: provider.oidcAuthorizationEndpoint ?? `${issuerBase}/authorize`,
    tokenEndpoint: provider.oidcTokenEndpoint ?? `${issuerBase}/token`,
    userinfoEndpoint: provider.oidcUserinfoEndpoint ?? `${issuerBase}/userinfo`,
    jwksUri: provider.oidcJwksUri ?? null
  }
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replaceAll('-', '+').replaceAll('_', '/')
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
  return Buffer.from(padded, 'base64')
}

async function verifyOidcIdToken({
  idToken,
  jwksUri,
  expectedIssuer,
  expectedAudience,
  expectedNonce
}: {
  idToken: string
  jwksUri: string
  expectedIssuer: string
  expectedAudience: string
  expectedNonce: string | null
}): Promise<Record<string, unknown> | null> {
  const parts = idToken.split('.')
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null

  let header: { alg?: string; kid?: string }
  let payload: Record<string, unknown>
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string
      kid?: string
    }
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as Record<string, unknown>
  } catch {
    return null
  }

  const alg = header.alg
  const nodeAlg =
    alg === 'RS256'
      ? 'RSA-SHA256'
      : alg === 'RS384'
        ? 'RSA-SHA384'
        : alg === 'RS512'
          ? 'RSA-SHA512'
          : alg === 'ES256'
            ? 'SHA256'
            : null
  if (!nodeAlg) return null

  const jwksRes = await fetch(jwksUri, { signal: AbortSignal.timeout(8_000) })
  if (!jwksRes.ok) return null
  const jwks = (await jwksRes.json()) as { keys?: Array<Record<string, unknown>> }
  const keys = Array.isArray(jwks.keys) ? jwks.keys : []
  const matching =
    (header.kid ? keys.find((k) => k.kid === header.kid) : undefined) ??
    keys.find((k) => k.use === 'sig' || k.kty === 'RSA' || k.kty === 'EC')
  if (!matching) return null

  let publicKey: ReturnType<typeof createPublicKey>
  try {
    publicKey = createPublicKey({
      key: matching as unknown as Parameters<typeof createPublicKey>[0] extends { key: infer K }
        ? K
        : never,
      format: 'jwk'
    })
  } catch {
    return null
  }

  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8')
  const signature = base64UrlDecode(parts[2])
  const valid =
    alg === 'ES256'
      ? verify(nodeAlg, signedContent, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
      : verify(nodeAlg, signedContent, publicKey, signature)
  if (!valid) return null

  const iss = typeof payload.iss === 'string' ? payload.iss.replace(/\/$/, '') : ''
  if (iss !== expectedIssuer.replace(/\/$/, '')) return null

  const aud = payload.aud
  const audMatches =
    (typeof aud === 'string' && aud === expectedAudience) ||
    (Array.isArray(aud) && aud.includes(expectedAudience))
  if (!audMatches) return null

  const nowSec = Math.floor(Date.now() / 1000)
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) return null
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) return null
  if (expectedNonce && payload.nonce !== expectedNonce) return null

  return payload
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
  const empty: SsoDiscoverResponseDto = {
    ssoEnabled: false,
    providerId: null,
    providerType: null,
    workspaceSlug: null,
    authorizeUrl: null
  }
  const atIndex = email.lastIndexOf('@')
  if (atIndex === -1) return empty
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
        domain_verified_at: string | Date | null
      }
    | undefined

  if (!row?.enabled) return empty

  // On multi-tenant Cloud, enforce Enterprise entitlement AND domain ownership verification.
  if (ctx.env.SUBIZA_DEPLOYMENT_MODE === 'cloud') {
    const allowed = await requireEnterprisePlan({
      ctx,
      workspaceId: row.workspace_id,
      feature: 'sso'
    })
    if (!allowed || !row.domain_verified_at) return empty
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
}): Promise<
  { ok: true; cookieHeader: string; sessionToken: string } | { ok: false; error: string }
> {
  const { and, auditLogs, eq, sessions, users, workspaceMembers } = ctx.deps.db
  const { generateUuidV7 } = ctx.deps.shared
  const normalizedEmail = email.trim().toLowerCase()
  const displayName = name.trim() || normalizedEmail.split('@')[0] || 'SSO User'
  const sessionToken = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)

  const result = await ctx.dbClients.adminDb.transaction(async (tx) => {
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
      const seatCheck = await ctx.deps.canAddWorkspaceMember({
        dbClients: ctx.dbClients,
        tx,
        workspaceId,
        env: ctx.env
      })
      if (!seatCheck.allowed) {
        return {
          ok: false as const,
          error: seatCheck.error ?? 'Workspace member limit reached'
        }
      }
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

    return { ok: true as const }
  })

  if (!result.ok) return result

  const sig = createHmac('sha256', ctx.env.BETTER_AUTH_SECRET).update(sessionToken).digest('base64')
  const signedValue = encodeURIComponent(`${sessionToken}.${sig}`)
  const isProd = ctx.env.NODE_ENV === 'production'
  const cookieName = isProd ? '__Secure-better-auth.session_token' : 'better-auth.session_token'
  let crossOrigin = false
  try {
    crossOrigin = new URL(ctx.env.APP_URL).origin !== new URL(ctx.env.PLATFORM_URL).origin
  } catch {
    crossOrigin = false
  }
  const sameSite = crossOrigin && isProd ? 'None' : 'Lax'
  const cookieParts = [
    `${cookieName}=${signedValue}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    `Max-Age=${7 * 24 * 60 * 60}`,
    ...(isProd ? ['Secure'] : [])
  ]

  return {
    ok: true,
    cookieHeader: cookieParts.join('; '),
    sessionToken
  }
}

export function createEnterpriseSsoModule(ctx: EnterprisePluginContext) {
  const { dbClients, authPlugin, keyConfig, env, deps } = ctx
  const { Elysia, z, encryptSecret, decryptSecret } = deps
  const { and, asc, auditLogs, eq, gt, isNull, ssoAuthStates, ssoProviders, withWorkspace } =
    deps.db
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
    .get('/providers', { requireAuth: true, params: wsParams }, async (context) => {
      const { params, user, status } = context as typeof context & { user?: { id: string } }
      if (!user) return status(401, { error: 'Unauthorized' })
      if (
        !(await requireEnterprisePlan({ ctx, workspaceId: params.workspaceId, feature: 'sso' }))
      ) {
        return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
      }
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
      { requireAuth: true, params: wsParams, body: upsertSsoProviderInputSchema },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: params.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }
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
        const verificationToken = `subiza-sso-verify=${randomBytes(16).toString('hex')}`
        const autoVerify = env.SUBIZA_DEPLOYMENT_MODE !== 'cloud'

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
                  idpCertificatePem:
                    body.idpCertificatePem ?? extractCertificateFromMetadata(body.metadataXmlOrUrl),
                  ssoUrl: body.ssoUrl ?? null,
                  oidcAuthorizationEndpoint: body.oidcAuthorizationEndpoint ?? null,
                  oidcTokenEndpoint: body.oidcTokenEndpoint ?? null,
                  oidcUserinfoEndpoint: body.oidcUserinfoEndpoint ?? null,
                  oidcJwksUri: body.oidcJwksUri ?? null,
                  domainVerificationToken: verificationToken,
                  domainVerifiedAt: autoVerify ? new Date() : null,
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
      { requireAuth: true, params: providerParams, body: upsertSsoProviderInputSchema.partial() },
      async (context) => {
        const { params, body, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: params.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }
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
            const setValues: Partial<typeof ssoProviders.$inferInsert> = {
              ...(body.providerType !== undefined ? { providerType: body.providerType } : {}),
              ...(body.domain !== undefined
                ? {
                    domain: body.domain.toLowerCase(),
                    ...(env.SUBIZA_DEPLOYMENT_MODE === 'cloud' ? { domainVerifiedAt: null } : {})
                  }
                : {}),
              ...(body.issuer !== undefined ? { issuer: body.issuer } : {}),
              ...(body.metadataXmlOrUrl !== undefined
                ? { metadataXmlOrUrl: body.metadataXmlOrUrl }
                : {}),
              ...(body.idpCertificatePem !== undefined
                ? { idpCertificatePem: body.idpCertificatePem }
                : {}),
              ...(body.ssoUrl !== undefined ? { ssoUrl: body.ssoUrl } : {}),
              ...(body.oidcAuthorizationEndpoint !== undefined
                ? { oidcAuthorizationEndpoint: body.oidcAuthorizationEndpoint }
                : {}),
              ...(body.oidcTokenEndpoint !== undefined
                ? { oidcTokenEndpoint: body.oidcTokenEndpoint }
                : {}),
              ...(body.oidcUserinfoEndpoint !== undefined
                ? { oidcUserinfoEndpoint: body.oidcUserinfoEndpoint }
                : {}),
              ...(body.oidcJwksUri !== undefined ? { oidcJwksUri: body.oidcJwksUri } : {}),
              ...(body.clientId !== undefined ? { clientId: body.clientId } : {}),
              ...(secretEncrypted !== undefined ? { clientSecretEncrypted: secretEncrypted } : {}),
              ...(body.defaultRole !== undefined ? { defaultRole: body.defaultRole } : {}),
              ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
              updatedAt: new Date()
            }
            const [row] = await tx
              .update(ssoProviders)
              .set(setValues)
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
    .post(
      '/providers/:providerId/verify-domain',
      { requireAuth: true, params: providerParams },
      async (context) => {
        const { params, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: params.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }
        const access = await requireEnterpriseWorkspaceRole({
          ctx,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })

        const [provider] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          (tx) =>
            tx
              .select()
              .from(ssoProviders)
              .where(
                and(
                  eq(ssoProviders.workspaceId, params.workspaceId),
                  eq(ssoProviders.id, params.providerId)
                )
              )
              .limit(1)
        )
        if (!provider) return status(404, { error: 'SSO provider not found' })
        const token =
          provider.domainVerificationToken ?? `subiza-sso-verify=${randomBytes(16).toString('hex')}`

        let verified = false
        try {
          const records = await resolveTxt(provider.domain)
          verified = records.some((chunks) => chunks.join('').trim() === token)
        } catch {
          verified = false
        }

        if (!verified) {
          return status(422, {
            error: `DNS TXT record not found on ${provider.domain}. Add a TXT record with value: ${token}`,
            expectedRecord: token
          })
        }

        const updated = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const [row] = await tx
              .update(ssoProviders)
              .set({
                domainVerificationToken: token,
                domainVerifiedAt: new Date(),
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
        return { verified: true, provider: updated }
      }
    )
    .delete(
      '/providers/:providerId',
      { requireAuth: true, params: providerParams },
      async (context) => {
        const { params, user, status } = context as typeof context & { user?: { id: string } }
        if (!user) return status(401, { error: 'Unauthorized' })
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: params.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }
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
      }
    )

  const publicSsoRoutes = new Elysia({
    name: 'ee:sso-public',
    prefix: '/api/v1/auth/sso'
  })
    .post('/discover', { body: ssoDiscoverInputSchema }, async ({ body }) => {
      return discoverSsoByEmail({ ctx, email: body.email })
    })
    .get('/metadata/:providerId', { params: publicProviderParams }, async ({ params, status }) => {
      const [provider] = await dbClients.adminDb
        .select()
        .from(ssoProviders)
        .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
        .limit(1)
      if (!provider || provider.providerType !== 'saml') {
        return status(404, { error: 'SAML provider not found' })
      }
      if (
        !(await requireEnterprisePlan({ ctx, workspaceId: provider.workspaceId, feature: 'sso' }))
      ) {
        return status(403, { error: 'Enterprise plan required' })
      }
      const publicId = toPublicId('ssoProvider', provider.id)
      const base = env.APP_URL.replace(/\/$/, '')
      const entityId = `${base}/api/v1/auth/sso/metadata/${publicId}`
      const acsUrl = `${base}/api/v1/auth/sso/callback/saml/${publicId}`
      return new Response(buildSamlSpMetadataXml({ entityId, acsUrl }), {
        status: 200,
        headers: { 'content-type': 'application/samlmetadata+xml; charset=utf-8' }
      })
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
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: provider.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }
        if (env.SUBIZA_DEPLOYMENT_MODE === 'cloud' && !provider.domainVerifiedAt) {
          return status(403, { error: 'SSO domain must be verified before sign-in' })
        }

        const stateId = randomBytes(16).toString('hex')
        const state = signSsoState(
          {
            stateId,
            providerId: provider.id,
            workspaceId: provider.workspaceId,
            exp: Date.now() + 10 * 60 * 1000
          },
          env.BETTER_AUTH_SECRET
        )
        const publicId = toPublicId('ssoProvider', provider.id)
        const base = env.APP_URL.replace(/\/$/, '')
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000)

        if (provider.providerType === 'oidc') {
          const endpoints = await resolveOidcEndpoints(provider)
          const codeVerifier = randomBytes(32).toString('base64url')
          const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
          const nonce = randomBytes(16).toString('hex')

          await dbClients.adminDb.insert(ssoAuthStates).values({
            stateId,
            providerId: provider.id,
            workspaceId: provider.workspaceId,
            kind: 'auth_state',
            codeVerifier,
            nonce,
            expiresAt
          })

          const authUrl = new URL(endpoints.authorizationEndpoint)
          if (provider.clientId) authUrl.searchParams.set('client_id', provider.clientId)
          authUrl.searchParams.set('response_type', 'code')
          authUrl.searchParams.set('scope', 'openid email profile')
          authUrl.searchParams.set(
            'redirect_uri',
            `${base}/api/v1/auth/sso/callback/oidc/${publicId}`
          )
          authUrl.searchParams.set('state', state)
          authUrl.searchParams.set('nonce', nonce)
          authUrl.searchParams.set('code_challenge', codeChallenge)
          authUrl.searchParams.set('code_challenge_method', 'S256')
          if (query.email) authUrl.searchParams.set('login_hint', query.email)
          return Response.redirect(authUrl.toString(), 302)
        }

        const destination =
          provider.ssoUrl ??
          (provider.metadataXmlOrUrl && /^https?:\/\//i.test(provider.metadataXmlOrUrl)
            ? provider.metadataXmlOrUrl
            : provider.issuer)
        const requestId = `_${randomBytes(16).toString('hex')}`
        await dbClients.adminDb.insert(ssoAuthStates).values({
          stateId,
          providerId: provider.id,
          workspaceId: provider.workspaceId,
          kind: 'auth_state',
          requestId,
          expiresAt
        })

        const entityId = `${base}/api/v1/auth/sso/metadata/${publicId}`
        const acsUrl = `${base}/api/v1/auth/sso/callback/saml/${publicId}`
        const samlRequest = buildSamlAuthnRequestParam({
          requestId,
          issuer: entityId,
          acsUrl,
          destination
        })
        const samlUrl = new URL(destination)
        samlUrl.searchParams.set('SAMLRequest', samlRequest)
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
          state: z.string().min(1)
        })
      },
      async ({ params, query, request, status }) => {
        const verifiedState = verifySsoState<{
          stateId: string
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

        // Atomically consume single-use state to prevent replay attacks.
        const [consumedState] = await dbClients.adminDb
          .update(ssoAuthStates)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(ssoAuthStates.stateId, verifiedState.stateId),
              eq(ssoAuthStates.providerId, params.providerId),
              isNull(ssoAuthStates.consumedAt),
              gt(ssoAuthStates.expiresAt, new Date())
            )
          )
          .returning()
        if (!consumedState) {
          return status(400, { error: 'SSO state already used or expired' })
        }

        const [provider] = await dbClients.adminDb
          .select()
          .from(ssoProviders)
          .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
          .limit(1)
        if (!provider || provider.providerType !== 'oidc') {
          return status(404, { error: 'OIDC SSO provider not found' })
        }
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: provider.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }

        const endpoints = await resolveOidcEndpoints(provider)
        const publicId = toPublicId('ssoProvider', provider.id)
        const redirectUri = `${env.APP_URL.replace(/\/$/, '')}/api/v1/auth/sso/callback/oidc/${publicId}`
        const clientSecret = provider.clientSecretEncrypted
          ? decryptSecret({
              ciphertext: provider.clientSecretEncrypted,
              workspaceId: provider.workspaceId,
              keyConfig
            })
          : null

        const tokenParams = new URLSearchParams({
          grant_type: 'authorization_code',
          code: query.code,
          redirect_uri: redirectUri
        })
        if (provider.clientId) tokenParams.set('client_id', provider.clientId)
        if (clientSecret) tokenParams.set('client_secret', clientSecret)
        if (consumedState.codeVerifier) {
          tokenParams.set('code_verifier', consumedState.codeVerifier)
        }

        let tokenRes: Response
        try {
          tokenRes = await fetch(endpoints.tokenEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: tokenParams,
            signal: AbortSignal.timeout(10_000)
          })
        } catch {
          return status(502, { error: 'Failed to reach OIDC token endpoint' })
        }
        if (!tokenRes.ok) {
          return status(401, { error: 'OIDC token exchange failed' })
        }

        const tokens = (await tokenRes.json()) as { id_token?: string; access_token?: string }
        let userEmail: string | null = null
        let userName = ''
        let emailVerified = true

        if (tokens.id_token && endpoints.jwksUri && provider.clientId) {
          const claims = await verifyOidcIdToken({
            idToken: tokens.id_token,
            jwksUri: endpoints.jwksUri,
            expectedIssuer: provider.issuer,
            expectedAudience: provider.clientId,
            expectedNonce: consumedState.nonce
          })
          if (!claims) {
            return status(401, { error: 'Invalid OIDC ID token signature or claims' })
          }
          userEmail = typeof claims.email === 'string' ? claims.email : null
          userName = typeof claims.name === 'string' ? claims.name : ''
          emailVerified = claims.email_verified !== false
        } else if (tokens.access_token && endpoints.userinfoEndpoint) {
          // Require explicit JWKS verification when an ID token is returned.
          if (tokens.id_token) {
            return status(401, { error: 'OIDC JWKS URI is required to verify ID token' })
          }
          try {
            const infoRes = await fetch(endpoints.userinfoEndpoint, {
              headers: { Authorization: `Bearer ${tokens.access_token}` },
              signal: AbortSignal.timeout(8_000)
            })
            if (infoRes.ok) {
              const info = (await infoRes.json()) as {
                email?: string
                name?: string
                email_verified?: boolean
              }
              userEmail = info.email ?? null
              userName = info.name ?? ''
              emailVerified = info.email_verified !== false
            }
          } catch {
            return status(502, { error: 'Failed to fetch OIDC userinfo' })
          }
        }

        if (!userEmail || !emailVerified) {
          return status(403, { error: 'OIDC provider did not return a verified email address' })
        }
        if (!userEmail.toLowerCase().endsWith(`@${provider.domain.toLowerCase()}`)) {
          return status(403, { error: 'SSO identity email does not match workspace SSO domain' })
        }

        const provisioned = await provisionSsoUserAndSession({
          ctx,
          workspaceId: provider.workspaceId,
          defaultRole: provider.defaultRole,
          email: userEmail,
          name: userName,
          providerId: provider.id,
          ipAddress: request.headers.get('x-forwarded-for'),
          userAgent: request.headers.get('user-agent')
        })
        if (!provisioned.ok) {
          return status(403, { error: provisioned.error })
        }

        return new Response(null, {
          status: 302,
          headers: {
            Location: `${env.PLATFORM_URL.replace(/\/$/, '')}/`,
            'Set-Cookie': provisioned.cookieHeader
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
          stateId: string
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

        const [consumedState] = await dbClients.adminDb
          .update(ssoAuthStates)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(ssoAuthStates.stateId, verifiedState.stateId),
              eq(ssoAuthStates.providerId, params.providerId),
              isNull(ssoAuthStates.consumedAt),
              gt(ssoAuthStates.expiresAt, new Date())
            )
          )
          .returning()
        if (!consumedState) {
          return status(400, { error: 'SAML RelayState already used or expired' })
        }

        const [provider] = await dbClients.adminDb
          .select()
          .from(ssoProviders)
          .where(and(eq(ssoProviders.id, params.providerId), eq(ssoProviders.enabled, true)))
          .limit(1)
        if (!provider || provider.providerType !== 'saml') {
          return status(404, { error: 'SAML SSO provider not found' })
        }
        if (
          !(await requireEnterprisePlan({ ctx, workspaceId: provider.workspaceId, feature: 'sso' }))
        ) {
          return status(403, { error: 'SAML/OIDC single sign-on requires the Enterprise plan' })
        }

        const idpCertificatePem =
          provider.idpCertificatePem ?? extractCertificateFromMetadata(provider.metadataXmlOrUrl)
        if (!idpCertificatePem) {
          return status(422, { error: 'SAML IdP X.509 certificate is not configured' })
        }

        const publicId = toPublicId('ssoProvider', provider.id)
        const base = env.APP_URL.replace(/\/$/, '')
        const verified = verifySamlResponse({
          samlResponseBase64: body.SAMLResponse,
          idpCertificatePem,
          expectedIssuer: provider.issuer,
          expectedAudience: `${base}/api/v1/auth/sso/metadata/${publicId}`,
          expectedInResponseTo: consumedState.requestId,
          expectedDomain: provider.domain
        })
        if (!verified.ok) {
          return status(403, { error: verified.error })
        }

        // Prevent SAML Assertion replay by recording the Assertion ID.
        const assertionStateKey = `saml:${provider.id}:${verified.assertion.assertionId}`
        const replayCheck = await dbClients.adminDb
          .insert(ssoAuthStates)
          .values({
            stateId: assertionStateKey,
            providerId: provider.id,
            workspaceId: provider.workspaceId,
            kind: 'saml_assertion',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            consumedAt: new Date()
          })
          .onConflictDoNothing()
          .returning({ stateId: ssoAuthStates.stateId })
        if (!replayCheck[0]) {
          return status(403, { error: 'SAML assertion has already been used' })
        }

        const provisioned = await provisionSsoUserAndSession({
          ctx,
          workspaceId: provider.workspaceId,
          defaultRole: provider.defaultRole,
          email: verified.assertion.email,
          name: verified.assertion.name,
          providerId: provider.id,
          ipAddress: request.headers.get('x-forwarded-for'),
          userAgent: request.headers.get('user-agent')
        })
        if (!provisioned.ok) {
          return status(403, { error: provisioned.error })
        }

        return new Response(null, {
          status: 302,
          headers: {
            Location: `${env.PLATFORM_URL.replace(/\/$/, '')}/`,
            'Set-Cookie': provisioned.cookieHeader
          }
        })
      }
    )

  return new Elysia({ name: 'ee:sso' }).use(workspaceSsoRoutes).use(publicSsoRoutes)
}
