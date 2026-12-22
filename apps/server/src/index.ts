import { createAuth } from '@subiza/auth'
import { createDbClients, runMigrations } from '@subiza/db'
import { type AppEnv, parseEnv } from '@subiza/env/server'
import { inAotBuild } from 'elysia'
import { createApp } from './app'
import { renderMagicLinkEmail, renderResetPasswordEmail, renderVerifyEmail } from './emails/render'
import { createLogger } from './libs/logger'
import { createServerSignupPolicy } from './libs/signup-policy'
import { sendSystemEmail } from './libs/system-email'

const aotBuild = inAotBuild()

// AOT builds import this entry to capture routes. Use a fixed production-like
// environment with placeholder credentials so the build never depends on local
// .env files or deployment secrets, and never talks to external services.
function createAotBuildEnv(): AppEnv {
  return parseEnv({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://subiza:subiza@localhost:5432/subiza',
    AUTO_MIGRATE: 'false',
    LOG_LEVEL: 'silent',
    SUBIZA_ENCRYPTION_KEY: '0'.repeat(64),
    BETTER_AUTH_SECRET: 'subiza-aot-build-placeholder-secret-0000000000'
  })
}

const env = aotBuild ? createAotBuildEnv() : parseEnv()
const logger = createLogger(aotBuild ? 'silent' : env.LOG_LEVEL)
const dbClients = createDbClients({
  appUrl: env.DATABASE_URL,
  adminUrl: env.DATABASE_ADMIN_URL
})

if (!aotBuild) {
  if (env.NODE_ENV === 'production') {
    const roleCheck = await dbClients.appPool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
    )
    const role = roleCheck.rows[0]
    if (!role || role.rolsuper || role.rolbypassrls) {
      throw new Error(
        'Production runtime DATABASE_URL must connect as a non-superuser role with NOBYPASSRLS for RLS enforcement'
      )
    }
  }

  if (env.AUTO_MIGRATE) {
    logger.info('Running startup database migrations (advisory-locked)...')
    await runMigrations({ adminPool: dbClients.adminPool })
    logger.info('Database migrations ready')
  }
}

const auth = createAuth({
  db: dbClients.appDb,
  env,
  signupPolicy: createServerSignupPolicy({ dbClients, env }),
  requireEmailVerification: env.SUBIZA_DEPLOYMENT_MODE === 'cloud',
  onMagicLink: async ({ email, url }) => {
    const { html, text } = await renderMagicLinkEmail({
      url,
      recipientEmail: email,
      appName: 'Subiza'
    })
    await sendSystemEmail({
      env,
      logger,
      to: email,
      subject: 'Sign in to Subiza',
      html,
      text,
      devLogContext: { email, url }
    })
  },
  onVerificationEmail: async ({ email, name, url }) => {
    const { html, text } = await renderVerifyEmail({
      url,
      recipientName: name,
      recipientEmail: email,
      appName: 'Subiza'
    })
    await sendSystemEmail({
      env,
      logger,
      to: email,
      subject: 'Verify your Subiza email',
      html,
      text,
      devLogContext: { email, url }
    })
  },
  onResetPassword: async ({ email, name, url }) => {
    const { html, text } = await renderResetPasswordEmail({
      url,
      recipientName: name,
      recipientEmail: email,
      appName: 'Subiza'
    })
    await sendSystemEmail({
      env,
      logger,
      to: email,
      subject: 'Reset your Subiza password',
      html,
      text,
      devLogContext: { email, url }
    })
  }
})

export const app = await createApp({
  env,
  dbClients,
  auth,
  logger,
  enableWorkers: !aotBuild
})

if (!aotBuild) {
  app.listen({
    port: env.PORT,
    hostname: env.HOST
  })

  logger.info({ host: env.HOST, port: env.PORT }, 'Subiza server listening')

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down Subiza server')
    await app.stop()
    await dbClients.close()
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}
