import { apiKey } from '@better-auth/api-key'
import { drizzleAdapter } from '@better-auth/drizzle-adapter'
import {
  accounts,
  apikeys,
  type DbClient,
  sessions,
  twoFactors,
  users,
  verifications
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7 } from '@subiza/shared'
import { betterAuth } from 'better-auth'
import { magicLink, twoFactor } from 'better-auth/plugins'

export interface CreateAuthInput {
  db: DbClient
  env: Pick<AppEnv, 'APP_URL' | 'PLATFORM_URL' | 'BETTER_AUTH_SECRET' | 'NODE_ENV'>
  onMagicLink?: (payload: { email: string; url: string }) => Promise<void> | void
}

export function createAuth({ db, env, onMagicLink }: CreateAuthInput) {
  const trustedOrigins = Array.from(new Set([env.APP_URL, env.PLATFORM_URL]))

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
        twoFactor: twoFactors,
        apikey: apikeys
      }
    }),
    emailAndPassword: {
      enabled: true,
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
      }
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: {
        enabled: true,
        maxAge: 60 * 5
      }
    },
    advanced: {
      useSecureCookies: env.NODE_ENV === 'production',
      database: {
        generateId: () => generateUuidV7()
      }
    },
    plugins: [
      twoFactor({
        issuer: 'Subiza'
      }),
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          if (onMagicLink) {
            await onMagicLink({ email, url })
            return
          }
          // M2 replaces this console fallback with the configured workspace EmailTransport.
          if (env.NODE_ENV !== 'production') {
            console.info(`[Subiza Magic Link] ${email}: ${url}`)
          }
        }
      }),
      apiKey({
        defaultPrefix: 'subiza_'
      })
    ]
  })
}

export type SubizaAuth = ReturnType<typeof createAuth>
