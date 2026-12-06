import { createHash } from 'node:crypto'
import type { SubizaAuth } from '@subiza/auth'
import { adminImpersonationSessions, and, type DbClients, eq, gt, isNull, users } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { hasMinimumPlatformRole, type PlatformRole } from '@subiza/shared'
import { Elysia } from 'elysia'

function parseAllowlist(raw: string | undefined): Set<string> {
  if (!raw) return new Set()
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  )
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx === -1) continue
    const key = part.slice(0, eqIdx).trim()
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim())
      } catch {
        return part.slice(eqIdx + 1).trim()
      }
    }
  }
  return null
}

export async function resolveActiveImpersonationSession({
  dbClients,
  request
}: {
  dbClients: DbClients
  request: Request
}): Promise<{ id: string; adminUserId: string; workspaceId: string; readOnly: boolean } | null> {
  const rawToken = extractCookieValue(request.headers.get('cookie'), 'subiza_impersonation')
  if (!rawToken) return null
  const tokenHash = createHash('sha256').update(rawToken).digest('hex')
  try {
    const [row] = await dbClients.adminDb
      .select({
        id: adminImpersonationSessions.id,
        adminUserId: adminImpersonationSessions.adminUserId,
        workspaceId: adminImpersonationSessions.workspaceId,
        readOnly: adminImpersonationSessions.readOnly
      })
      .from(adminImpersonationSessions)
      .where(
        and(
          eq(adminImpersonationSessions.tokenHash, tokenHash),
          isNull(adminImpersonationSessions.revokedAt),
          gt(adminImpersonationSessions.expiresAt, new Date())
        )
      )
      .limit(1)
    return row ?? null
  } catch {
    return null
  }
}

export async function resolvePlatformAccess({
  dbClients,
  env,
  userId,
  email,
  emailVerified
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'ADMIN_ALLOWLIST_EMAILS' | 'ADMIN_REQUIRE_2FA'> &
    Partial<Pick<AppEnv, 'NODE_ENV' | 'SUBIZA_DEPLOYMENT_MODE'>>
  userId: string
  email: string
  emailVerified?: boolean | undefined
}): Promise<{ role: PlatformRole; twoFactorEnabled: boolean }> {
  const allowlist = parseAllowlist(env.ADMIN_ALLOWLIST_EMAILS)
  const normalizedEmail = email.trim().toLowerCase()

  let dbRole: PlatformRole = 'user'
  let twoFactorEnabled = false
  let dbEmailVerified = Boolean(emailVerified)
  try {
    const [row] = await dbClients.adminDb
      .select({
        platformRole: users.platformRole,
        twoFactorEnabled: users.twoFactorEnabled,
        emailVerified: users.emailVerified
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    if (row) {
      dbRole = (row.platformRole as PlatformRole) ?? 'user'
      twoFactorEnabled = Boolean(row.twoFactorEnabled)
      dbEmailVerified = Boolean(row.emailVerified)
    }
  } catch (error) {
    // Only allow fallback in test doubles without real Postgres users table
    if (env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'test') {
      throw error
    }
  }

  const canUseAllowlist = env.SUBIZA_DEPLOYMENT_MODE !== 'cloud' || dbEmailVerified
  const effectiveRole: PlatformRole =
    canUseAllowlist &&
    allowlist.has(normalizedEmail) &&
    !hasMinimumPlatformRole({ role: dbRole, required: 'super_admin' })
      ? 'super_admin'
      : dbRole

  return { role: effectiveRole, twoFactorEnabled }
}

/**
 * Shared authentication macro plugin (Elysia v2 macro `derive`).
 * Mounts no routes itself so feature modules can `.use(authPlugin)` without path side effects.
 */
export function createAuthPlugin({
  auth,
  dbClients,
  env
}: {
  auth: SubizaAuth
  dbClients?: DbClients | undefined
  env?:
    | (Pick<AppEnv, 'ADMIN_ALLOWLIST_EMAILS' | 'ADMIN_REQUIRE_2FA'> &
        Partial<Pick<AppEnv, 'NODE_ENV' | 'SUBIZA_DEPLOYMENT_MODE'>>)
    | undefined
}) {
  return new Elysia({ name: 'plugin:auth' }).macro({
    requireAuth: {
      async derive({ request, status }) {
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) {
          return status(401, { error: 'Unauthorized' })
        }
        return {
          user: session.user,
          session: session.session
        }
      }
    },
    requirePlatformAdmin: {
      async derive({ request, status }) {
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) {
          return status(401, { error: 'Unauthorized' })
        }
        if (!dbClients || !env) {
          return status(403, { error: 'Platform admin access is not configured' })
        }
        let access: { role: PlatformRole; twoFactorEnabled: boolean }
        try {
          access = await resolvePlatformAccess({
            dbClients,
            env,
            userId: session.user.id,
            email: session.user.email,
            emailVerified: Boolean((session.user as { emailVerified?: boolean }).emailVerified)
          })
        } catch {
          return status(403, { error: 'Platform administrator verification failed' })
        }
        if (!hasMinimumPlatformRole({ role: access.role, required: 'support_ops' })) {
          return status(403, { error: 'Platform administrator access required' })
        }
        if (env.ADMIN_REQUIRE_2FA && !access.twoFactorEnabled) {
          return status(403, {
            error: 'Two-factor authentication is required for platform administrators'
          })
        }
        return {
          user: session.user,
          session: session.session,
          platformRole: access.role
        }
      }
    }
  })
}
