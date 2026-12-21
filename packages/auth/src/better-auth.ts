import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import { accounts, type DbClient, sessions, twoFactors, users, verifications } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7 } from '@subiza/shared'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { bearer, magicLink, twoFactor } from 'better-auth/plugins'

/**
 * Decision returned by the injected sign-up policy. Keeping the policy outside this
 * package lets the server own tenancy rules (setup, invites, deployment mode) while
 * Better Auth stays a thin identity layer.
 */
export type SignupDecision = { allowed: true } | { allowed: false; reason: string }

export interface SignupPolicyInput {
  email: string
  emailVerified: boolean
}

export type SignupPolicy = (input: SignupPolicyInput) => Promise<SignupDecision> | SignupDecision

export type SocialProviderId = 'google' | 'github'

type AuthEnv = Pick<
  AppEnv,
  | 'APP_URL'
  | 'PLATFORM_URL'
  | 'BETTER_AUTH_SECRET'
  | 'NODE_ENV'
  | 'GOOGLE_CLIENT_ID'
  | 'GOOGLE_CLIENT_SECRET'
  | 'GITHUB_CLIENT_ID'
  | 'GITHUB_CLIENT_SECRET'
> & {
  ADMIN_URL?: string | undefined
}

export interface CreateAuthInput {
  db: DbClient
  env: AuthEnv
  /**
   * Single gate for every account-creation path (email/password, magic link, OAuth).
   * Runs in Better Auth's `user.create.before` database hook.
   */
  signupPolicy: SignupPolicy
  /** Cloud mode requires a verified email before a password session can be created. */
  requireEmailVerification?: boolean
  onMagicLink?: (payload: { email: string; url: string }) => Promise<void> | void
  onVerificationEmail?: (payload: {
    email: string
    name: string
    url: string
  }) => Promise<void> | void
  onResetPassword?: (payload: { email: string; name: string; url: string }) => Promise<void> | void
}

/** Returns the social providers that have both client id and secret configured. */
export function getEnabledSocialProviders(env: AuthEnv): SocialProviderId[] {
  const enabled: SocialProviderId[] = []
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) enabled.push('google')
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) enabled.push('github')
  return enabled
}

function buildSocialProviders(env: AuthEnv) {
  return {
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {}),
    ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
      ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
      : {})
  }
}

export function createAuth({
  db,
  env,
  signupPolicy,
  requireEmailVerification = false,
  onMagicLink,
  onVerificationEmail,
  onResetPassword
}: CreateAuthInput) {
  const trustedOrigins = Array.from(
    new Set([env.APP_URL, env.PLATFORM_URL, ...(env.ADMIN_URL ? [env.ADMIN_URL] : [])])
  )

  return betterAuth({
    appName: 'Subiza',
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        twoFactor: twoFactors
      }
    }),
    emailAndPassword: {
      enabled: true,
      // Sign-up stays technically enabled: `disableSignUp` would also block the trusted
      // server-side calls used by setup/invites. The `user.create.before` hook decides instead.
      requireEmailVerification,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      password: {
        hash: async (password) =>
          Bun.password.hash(password, {
            algorithm: 'argon2id',
            memoryCost: 19_456,
            timeCost: 2
          }),
        verify: async ({ hash, password }) => Bun.password.verify(password, hash)
      },
      sendResetPassword: async ({ user, url }) => {
        if (onResetPassword) {
          await onResetPassword({ email: user.email, name: user.name, url })
          return
        }
        if (env.NODE_ENV !== 'production') {
          console.info(`[Subiza Reset Password] ${user.email}: ${url}`)
        }
      }
    },
    emailVerification: {
      sendOnSignUp: requireEmailVerification,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        if (onVerificationEmail) {
          await onVerificationEmail({ email: user.email, name: user.name, url })
          return
        }
        if (env.NODE_ENV !== 'production') {
          console.info(`[Subiza Verify Email] ${user.email}: ${url}`)
        }
      }
    },
    socialProviders: buildSocialProviders(env),
    account: {
      accountLinking: {
        enabled: true,
        // Google always returns verified emails, so linking to an existing password account
        // is safe. GitHub links only when it reports the email as verified (Better Auth default).
        trustedProviders: ['google']
      }
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: false
      }
    },
    rateLimit: {
      enabled: env.NODE_ENV === 'production',
      window: 60,
      max: 100,
      customRules: {
        '/sign-up/email': { window: 60, max: 5 },
        '/sign-in/email': { window: 60, max: 10 },
        '/sign-in/magic-link': { window: 60, max: 5 },
        '/send-verification-email': { window: 60, max: 3 },
        '/request-password-reset': { window: 60, max: 3 },
        '/reset-password': { window: 60, max: 5 },
        '/two-factor/verify-totp': { window: 60, max: 5 },
        '/two-factor/verify-backup-code': { window: 60, max: 5 }
      }
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const decision = await signupPolicy({
              email: user.email.toLowerCase(),
              emailVerified: Boolean(user.emailVerified)
            })
            if (!decision.allowed) {
              throw new APIError('FORBIDDEN', { message: decision.reason })
            }
          }
        }
      }
    },
    advanced: {
      useSecureCookies: env.NODE_ENV === 'production',
      database: {
        generateId: () => generateUuidV7()
      }
    },
    plugins: [
      bearer(),
      twoFactor({
        issuer: 'Subiza'
      }),
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          if (onMagicLink) {
            await onMagicLink({ email, url })
            return
          }
          if (env.NODE_ENV !== 'production') {
            console.info(`[Subiza Magic Link] ${email}: ${url}`)
          }
        }
      })
    ]
  })
}

export type SubizaAuth = ReturnType<typeof createAuth>
