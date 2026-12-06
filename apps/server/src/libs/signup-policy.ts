import type { SignupPolicy } from '@subiza/auth'
import { type DbClients, eq, platformSettings, sql } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { platformFlagsSchema } from '@subiza/shared'
import { getTrustedSignup } from './signup-context'

export interface CreateServerSignupPolicyInput {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE'> & Partial<Pick<AppEnv, 'NODE_ENV'>>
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
      let signupEnabledOverride: boolean | null = null
      try {
        const [row] = await dbClients.adminDb
          .select({ valueJson: platformSettings.valueJson })
          .from(platformSettings)
          .where(eq(platformSettings.key, 'platform.flags'))
          .limit(1)
        if (row?.valueJson) {
          signupEnabledOverride = platformFlagsSchema.parse(row.valueJson).signupEnabledOverride
        }
      } catch {
        // Only fall open in unit test doubles without platform_settings
        if (env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'test') {
          return {
            allowed: false,
            reason: 'Sign-up verification is temporarily unavailable. Please try again shortly.'
          }
        }
      }
      if (signupEnabledOverride === false) {
        return {
          allowed: false,
          reason: 'Public sign-up is temporarily paused by platform administrators.'
        }
      }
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
