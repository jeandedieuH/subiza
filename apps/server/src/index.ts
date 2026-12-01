import { createAuth } from '@subiza/auth'
import { createDbClients, runMigrations } from '@subiza/db'
import { parseEnv } from '@subiza/shared'
import { createApp } from './app'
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
  env
})

export const app = await createApp({ env, dbClients, auth, logger })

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
