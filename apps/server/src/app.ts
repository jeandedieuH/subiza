import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cors } from '@elysia/cors'
import { staticPlugin } from '@elysia/static'
import type { SubizaAuth } from '@subiza/auth'
import { ImapPollingWorker } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/shared'
import { Elysia, NotFound, ValidationError } from 'elysia'
import { loadEnterprisePlugins } from './libs/ee-loader'
import type { AppLogger } from './libs/logger'
import { createInMemoryPubSub, createPostgresPubSub } from './libs/pubsub'
import { RealtimeHub } from './libs/realtime-hub'
import { createStorageDriver } from './libs/storage'
import { createAttachmentsModule } from './modules/attachments'
import { createChannelsModule } from './modules/channels'
import {
  ingestInboundEmail,
  loadImapTargets,
  saveImapTargetState
} from './modules/channels/service'
import { createContactsModule } from './modules/contacts'
import { createConversationsModule } from './modules/conversations'
import { createHealthModule } from './modules/health'
import { createRealtimeModule } from './modules/realtime'
import { createSetupModule } from './modules/setup'
import { createWidgetModule } from './modules/widget'
import { createWorkspacesModule } from './modules/workspaces'
import { createAuthPlugin } from './plugins/auth'

export interface CreateAppInput {
  env: AppEnv
  dbClients: DbClients
  auth: SubizaAuth
  logger: AppLogger
  enableWorkers?: boolean
}

export async function createApp({
  env,
  dbClients,
  auth,
  logger,
  enableWorkers = false
}: CreateAppInput) {
  const authPlugin = createAuthPlugin({ auth })
  const keyConfig = {
    currentKeyHex: env.SUBIZA_ENCRYPTION_KEY,
    previousKeysRaw: env.SUBIZA_ENCRYPTION_KEYS_PREVIOUS
  }

  const storageDriver = createStorageDriver(env)
  const pubsub =
    env.NODE_ENV === 'test'
      ? createInMemoryPubSub()
      : createPostgresPubSub({
          connectionString: env.DATABASE_URL,
          dbClients,
          logger
        })
  await pubsub.start()
  const realtimeHub = new RealtimeHub(pubsub)

  // Pre-built Vite Agent Inbox SPA & Shadow DOM Widget locations in production mode
  const platformDistDir = resolve(import.meta.dir, '../../platform/dist')
  const indexHtmlPath = resolve(platformDistDir, 'index.html')
  const hasPlatformDist = existsSync(indexHtmlPath)
  const widgetDistDir = resolve(import.meta.dir, '../../widget/dist')
  const hasWidgetDist = existsSync(widgetDistDir)

  const app = new Elysia({ name: 'subiza-app' })
    .use(
      cors({
        origin: ({ headers }) => {
          const origin = headers.get('origin')
          if (!origin) return true
          return origin === env.APP_URL || origin === env.WEB_URL
        },
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id']
      })
    )
    // Customer websites embed the widget cross-origin using Bearer tokens rather than cookies
    .onAfterHandle(({ request, set }) => {
      const pathname = new URL(request.url).pathname
      if (pathname.startsWith('/api/v1/widget/') || pathname.startsWith('/widget/')) {
        set.headers['Access-Control-Allow-Origin'] = '*'
        set.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
        set.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
      }
    })
    .options('/api/v1/widget/*', ({ set }) => {
      set.headers['Access-Control-Allow-Origin'] = '*'
      set.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
      set.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
      return ''
    })
    .onError(ValidationError, ({ error, status }) =>
      status(422, {
        error: 'Validation failed',
        details: error.message
      })
    )
    .onError(NotFound, ({ request, status }) => {
      const pathname = new URL(request.url).pathname
      if (
        hasPlatformDist &&
        request.method === 'GET' &&
        !pathname.startsWith('/api/') &&
        !pathname.startsWith('/health/') &&
        !pathname.startsWith('/widget/') &&
        !pathname.startsWith('/ws/')
      ) {
        return Bun.file(indexHtmlPath)
      }
      return status(404, { error: 'Not found' })
    })
    .onError(({ error, request, status }) => {
      logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
          method: request.method,
          path: new URL(request.url).pathname
        },
        'Unhandled request error'
      )

      return status(500, { error: 'Internal server error' })
    })
    .mount(auth.handler)
    .use(createHealthModule({ dbClients }))
    .use(createSetupModule({ dbClients, auth, keyConfig }))
    .use(createWorkspacesModule({ dbClients, authPlugin }))
    .use(createContactsModule({ dbClients, authPlugin }))
    .use(
      createConversationsModule({
        dbClients,
        authPlugin,
        realtimeHub,
        keyConfig,
        storageDriver
      })
    )
    .use(
      createChannelsModule({
        dbClients,
        authPlugin,
        keyConfig,
        realtimeHub,
        storageDriver,
        env,
        logger
      })
    )
    .use(createAttachmentsModule({ dbClients, authPlugin, storageDriver, env }))
    .use(createWidgetModule({ dbClients, env, keyConfig, realtimeHub }))
    .use(createRealtimeModule({ dbClients, auth, env, realtimeHub }))

  await loadEnterprisePlugins({
    app,
    licenseKey: env.SUBIZA_LICENSE_KEY,
    logger
  })

  if (hasWidgetDist) {
    app.use(
      staticPlugin({
        assets: widgetDistDir,
        prefix: '/widget'
      })
    )
  }

  if (hasPlatformDist) {
    app.use(
      staticPlugin({
        assets: platformDistDir,
        prefix: '/'
      })
    )
  }

  const roles = env.SUBIZA_ROLE.split(',').map((r) => r.trim().toLowerCase())
  const shouldRunImapWorker = enableWorkers && (roles.includes('all') || roles.includes('worker'))
  const imapWorker = shouldRunImapWorker
    ? new ImapPollingWorker({
        loadTargets: () => loadImapTargets({ dbClients, keyConfig }),
        saveState: ({ connectionId, workspaceId, uidValidity, lastUid }) =>
          saveImapTargetState({ dbClients, connectionId, workspaceId, uidValidity, lastUid }),
        onEmail: async ({ workspaceId, email }) => {
          await ingestInboundEmail({
            dbClients,
            keyConfig,
            realtimeHub,
            storageDriver,
            env,
            workspaceId,
            email,
            logger
          })
        },
        logger,
        intervalMs: 30_000
      })
    : null

  if (imapWorker) {
    imapWorker.start()
  }

  // Expose lifecycle cleanup on app stop
  const originalStop = app.stop.bind(app)
  app.stop = async (closeActiveConnections?: boolean) => {
    imapWorker?.stop()
    realtimeHub.close()
    await pubsub.close()
    return originalStop(closeActiveConnections)
  }

  return app
}

export type App = Awaited<ReturnType<typeof createApp>>
