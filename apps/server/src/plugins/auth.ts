import type { SubizaAuth } from '@subiza/auth'
import { type DbClients, eq, users } from '@subiza/db'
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

export async function resolvePlatformAccess({
  dbClients,
  env,
  userId,
  email
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'ADMIN_ALLOWLIST_EMAILS' | 'ADMIN_REQUIRE_2FA'>
  userId: string
  email: string
}): Promise<{ role: PlatformRole; twoFactorEnabled: boolean }> {
  const allowlist = parseAllowlist(env.ADMIN_ALLOWLIST_EMAILS)
  const normalizedEmail = email.trim().toLowerCase()

  let dbRole: PlatformRole = 'user'
  let twoFactorEnabled = false
  try {
    const [row] = await dbClients.adminDb
      .select({ platformRole: users.platformRole, twoFactorEnabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
    if (row) {
      dbRole = (row.platformRole as PlatformRole) ?? 'user'
      twoFactorEnabled = Boolean(row.twoFactorEnabled)
    }
  } catch {
    // Graceful fallback in minimal fakeDb unit tests
  }

  const effectiveRole: PlatformRole =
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
  env?: Pick<AppEnv, 'ADMIN_ALLOWLIST_EMAILS' | 'ADMIN_REQUIRE_2FA'> | undefined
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
        const access = await resolvePlatformAccess({
          dbClients,
          env,
          userId: session.user.id,
          email: session.user.email
        })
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
