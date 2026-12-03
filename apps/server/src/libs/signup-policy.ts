import type { SignupPolicy } from '@subiza/auth'
import { type DbClients, sql } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { getTrustedSignup } from './signup-context'

export interface CreateServerSignupPolicyInput {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE'>
}

const SELF_HOSTED_SIGNUP_DENIED_REASON =
  'Public sign-up is disabled on this self-hosted instance. Ask an administrator for an invitation.'

/**
 * Central account-creation policy enforced by Better Auth's `user.create.before` hook
 * across email/password, magic link, and OAuth sign-ups.
 */
export function createServerSignupPolicy({
  dbClients,
  env
}: CreateServerSignupPolicyInput): SignupPolicy {
  return async ({ email, emailVerified }) => {
    const normalizedEmail = email.trim().toLowerCase()

    const trusted = getTrustedSignup()
    if (trusted && trusted.email === normalizedEmail) {
      return { allowed: true }
    }

    if (env.SUBIZA_DEPLOYMENT_MODE === 'cloud') {
      return { allowed: true }
    }

    if (emailVerified) {
      const result = await dbClients.appDb.execute<{ has_invite: boolean }>(
        sql`SELECT subiza_has_pending_invitation(${normalizedEmail}) AS has_invite`
      )
      if (result.rows[0]?.has_invite) {
        return { allowed: true }
      }
    }

    return {
      allowed: false,
      reason: SELF_HOSTED_SIGNUP_DENIED_REASON
    }
  }
}
