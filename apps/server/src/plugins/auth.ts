import type { SubizaAuth } from '@subiza/auth'
import { Elysia } from 'elysia'

/**
 * Shared authentication macro plugin (Elysia v2 macro `derive`).
 * Mounts no routes itself so feature modules can `.use(authPlugin)` without path side effects.
 */
export function createAuthPlugin({ auth }: { auth: SubizaAuth }) {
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
    }
  })
}
