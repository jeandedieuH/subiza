import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cors } from '@elysia/cors'
import { staticPlugin } from '@elysia/static'
import type { SubizaAuth } from '@subiza/auth'
import { ImapPollingWorker } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/shared'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia, NotFound, ValidationError } from 'elysia'
import { loadEnterprisePlugins } from './libs/ee-loader'
import { createMemoryJobQueue, PgBossJobQueue } from './libs/job-queue'
import type { AppLogger } from './libs/logger'
import { createInMemoryPubSub, createPostgresPubSub } from './libs/pubsub'
import { RealtimeHub } from './libs/realtime-hub'
import { createStorageDriver } from './libs/storage'
import { createAiModule } from './modules/ai'
import { aiJobNames } from './modules/ai/jobs'
import { processAiTurn } from './modules/ai/service'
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
import { createHelpCenterModule } from './modules/help-center'
import { renderHelpCenter } from './modules/help-center/service'
import { createKnowledgeModule } from './modules/knowledge'
import {
  ingestKbArticle,
  knowledgeJobNames,
  processKbReindexJob,
  syncKbSource
} from './modules/knowledge/service'
import { createMcpModule } from './modules/mcp'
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
  const jobQueue =
    env.NODE_ENV === 'test'
      ? createMemoryJobQueue()
      : new PgBossJobQueue({ connectionString: env.DATABASE_ADMIN_URL ?? env.DATABASE_URL, logger })
  await jobQueue.start()

  // Contact-authored timeline messages are the single ingestion signal for both
  // widget and email channels. Queueing here avoids channel-specific duplication;
  // the worker itself applies autonomy-mode and loop-prevention decisions.
  const unsubscribeAiIngestionTrigger = pubsub.subscribe((envelope) => {
    if (
      envelope.kind !== 'timeline.event.created' ||
      envelope.event.actorType !== 'contact' ||
      envelope.event.eventType !== 'message'
    )
      return

    const conversationId = safeParsePublicId('conversation', envelope.event.conversationId)
    if (!conversationId) return
    jobQueue
      .send(
        aiJobNames.processTurn,
        { workspaceId: envelope.workspaceId, conversationId },
        { singletonKey: `ai-turn:${conversationId}` }
      )
      .catch((error) =>
        logger.warn(
          { err: error instanceof Error ? error.message : String(error) },
          'Could not queue autonomous AI turn'
        )
      )
  })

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
    .onError(NotFound, async ({ request, status }) => {
      const pathname = new URL(request.url).pathname
      if (
        request.method === 'GET' &&
        !pathname.startsWith('/api/') &&
        !pathname.startsWith('/health/') &&
        !pathname.startsWith('/widget/') &&
        !pathname.startsWith('/ws/') &&
        !pathname.startsWith('/help/')
      ) {
        const host = request.headers.get('host')?.split(':')[0]?.toLowerCase()
        const appHost = new URL(env.APP_URL).host.split(':')[0]?.toLowerCase()
        const webHost = new URL(env.WEB_URL).host.split(':')[0]?.toLowerCase()
        if (host && host !== appHost && host !== webHost) {
          const result = await renderHelpCenter({
            auth,
            dbClients,
            request,
            workspaceKey: host,
            byDomain: true
          })
          if (result.status !== 404) {
            return new Response(result.body, {
              status: result.status,
              headers: {
                'content-type': result.contentType ?? 'text/html; charset=utf-8',
                ...(result.etag ? { etag: result.etag } : {})
              }
            })
          }
        }
        if (hasPlatformDist) return Bun.file(indexHtmlPath)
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
    .use(createKnowledgeModule({ dbClients, authPlugin, jobQueue, env }))
    .use(createAiModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
    .use(createMcpModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
    .use(createHelpCenterModule({ dbClients, auth }))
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

  const shouldRunKnowledgeWorker =
    enableWorkers && (roles.includes('all') || roles.includes('worker'))
  if (shouldRunKnowledgeWorker) {
    await jobQueue.work(knowledgeJobNames.articleIngest, async (data) => {
      const job = data as { workspaceId: string; articleId: string }
      await ingestKbArticle({
        dbClients,
        encryptionKey: env.SUBIZA_ENCRYPTION_KEY,
        workspaceId: job.workspaceId,
        articleId: job.articleId
      })
    })
    await jobQueue.work(knowledgeJobNames.sourceSync, async (data) => {
      const job = data as { workspaceId: string; sourceId: string }
      await syncKbSource({
        dbClients,
        encryptionKey: env.SUBIZA_ENCRYPTION_KEY,
        jobQueue,
        workspaceId: job.workspaceId,
        sourceId: job.sourceId
      })
    })
    await jobQueue.work(knowledgeJobNames.reindex, async (data) => {
      const job = data as { workspaceId: string; jobId: string }
      await processKbReindexJob({
        dbClients,
        encryptionKey: env.SUBIZA_ENCRYPTION_KEY,
        workspaceId: job.workspaceId,
        jobId: job.jobId
      })
    })
    await jobQueue.work(aiJobNames.processTurn, async (data) => {
      const job = data as {
        workspaceId: string
        conversationId: string
        continuationApprovalId?: string
      }
      await processAiTurn({
        dbClients,
        realtimeHub,
        keyConfig,
        env,
        storageDriver,
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        continuationApprovalId: job.continuationApprovalId
      })
    })
  }

  // Expose lifecycle cleanup on app stop
  const originalStop = app.stop.bind(app)
  app.stop = async (closeActiveConnections?: boolean) => {
    imapWorker?.stop()
    unsubscribeAiIngestionTrigger()
    realtimeHub.close()
    await pubsub.close()
    await jobQueue.stop()
    return originalStop(closeActiveConnections)
  }

  return app
}

export type App = Awaited<ReturnType<typeof createApp>>
