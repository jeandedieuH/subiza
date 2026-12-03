import { createAuth } from '@subiza/auth'
import { sendSystemSmtpEmail } from '@subiza/channels'
import { createDbClients, runMigrations } from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { createApp } from './app'
import { renderMagicLinkEmail } from './emails/render'
import { createLogger } from './libs/logger'

const env = parseEnv()
const logger = createLogger(env.LOG_LEVEL)
const dbClients = createDbClients({
  appUrl: env.DATABASE_URL,
  adminUrl: env.DATABASE_ADMIN_URL
})

if (env.AUTO_MIGRATE) {
  logger.info('Running startup database migrations (advisory-locked)...')
  await runMigrations({ adminPool: dbClients.adminPool })
  logger.info('Database migrations ready')
}

const auth = createAuth({
  db: dbClients.appDb,
  env,
  onMagicLink: async ({ email, url }) => {
    if (!env.SMTP_HOST || !env.MAIL_FROM) {
      if (env.NODE_ENV !== 'production') {
        logger.info(
          { email, url },
          'Magic link generated (configure SMTP_HOST & MAIL_FROM to send)'
        )
      }
      return
    }
    const { html, text } = await renderMagicLinkEmail({
      url,
      recipientEmail: email,
      appName: 'Subiza'
    })
    await sendSystemSmtpEmail({
      smtpHost: env.SMTP_HOST,
      smtpPort: env.SMTP_PORT,
      smtpSecure: env.SMTP_SECURE,
      smtpUser: env.SMTP_USER,
      smtpPass: env.SMTP_PASSWORD,
      from: env.MAIL_FROM,
      to: email,
      subject: 'Sign in to Subiza',
      html,
      text
    })
  }
})

export const app = await createApp({
  env,
  dbClients,
  auth,
  logger,
  enableWorkers: true
})

app.listen({
  port: env.PORT,
  hostname: env.HOST
})

logger.info({ host: env.HOST, port: env.PORT }, 'Subiza server listening')

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down Subiza server')
  await app.stop()
  await dbClients.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
