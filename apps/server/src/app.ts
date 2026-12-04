import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cors } from '@elysia/cors'
import { openapi } from '@elysia/openapi'
import { staticPlugin } from '@elysia/static'
import type { SubizaAuth } from '@subiza/auth'
import { ImapPollingWorker } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia, NotFound, ValidationError } from 'elysia'
import { loadEnterprisePlugins } from './libs/ee-loader'
import { createMemoryJobQueue, PgBossJobQueue } from './libs/job-queue'
import type { AppLogger } from './libs/logger'
import { createInMemoryPubSub, createPostgresPubSub, createValkeyPubSub } from './libs/pubsub'
import { RealtimeHub } from './libs/realtime-hub'
import { createStorageDriver } from './libs/storage'
import { createAdminModule } from './modules/admin'
import { createAiModule } from './modules/ai'
import { aiJobNames } from './modules/ai/jobs'
import { invalidatePlatformAiCache } from './modules/ai/managed-runtime'
import { processAiTurn } from './modules/ai/service'
import {
  analyticsJobNames,
  createAnalyticsModule,
  rollupWorkspaceAnalytics
} from './modules/analytics'
import { createAttachmentsModule } from './modules/attachments'
import { createAutomationModule } from './modules/automation'
import { automationJobNames } from './modules/automation/jobs'
import { executeWorkflowsForEvent, scanSlaViolations } from './modules/automation/service'
import { createChannelsModule } from './modules/channels'
import {
  ingestInboundEmail,
  loadImapTargets,
  saveImapTargetState
} from './modules/channels/service'
import { createWhatsappModule } from './modules/channels/whatsapp-module'
import { createContactsModule } from './modules/contacts'
import { createConversationsModule } from './modules/conversations'
import { createDeveloperModule } from './modules/developer'
import { developerJobNames } from './modules/developer/jobs'
import { createDeveloperPublicApiModule } from './modules/developer/public-api'
import { processWebhookDelivery, queueStandardWebhookEvent } from './modules/developer/service'
import { createEngagementModule, privacyJobNames, sweepRetention } from './modules/engagement'
import { createGitopsModule } from './modules/gitops'
import { createHealthModule } from './modules/health'
import { createHelpCenterModule } from './modules/help-center'
import { renderHelpCenter } from './modules/help-center/service'
import { createImportersModule } from './modules/importers'
import { migrationJobNames } from './modules/importers/jobs'
import { processMigrationImport } from './modules/importers/service'
import { createIntegrationsModule } from './modules/integrations'
import {
  echoAgentMessageToExternalProviders,
  integrationJobNames,
  pollAllDiscordConnections
} from './modules/integrations/sync'
import { createIntegrationWebhooksModule } from './modules/integrations/webhooks'
import {
  createPublicInvitationsModule,
  createWorkspaceInvitationsModule
} from './modules/invitations'
import { createKnowledgeModule } from './modules/knowledge'
import {
  ingestKbArticle,
  knowledgeJobNames,
  processKbReindexJob,
  syncKbSource
} from './modules/knowledge/service'
import { createMcpModule } from './modules/mcp'
import { createRealtimeModule } from './modules/realtime'
import { createInstanceModule, createSetupModule } from './modules/setup'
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
  const authPlugin = createAuthPlugin({ auth, dbClients, env })
  const keyConfig = {
    currentKeyHex: env.SUBIZA_ENCRYPTION_KEY,
    previousKeysRaw: env.SUBIZA_ENCRYPTION_KEYS_PREVIOUS
  }

  const storageDriver = createStorageDriver(env)
  const pubsub =
    env.NODE_ENV === 'test'
      ? createInMemoryPubSub()
      : env.PUBSUB_DRIVER === 'valkey'
        ? createValkeyPubSub({ url: env.VALKEY_URL, logger })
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

  const unsubscribePlatformCache = pubsub.subscribe((envelope) => {
    if (envelope.kind === 'platform.ai.config.updated') {
      invalidatePlatformAiCache()
    }
  })

  // Timeline publication is the central fan-out point for workflow triggers, outbound
  // webhooks, and connector echo. Channel services only persist/publish canonical events.
  const unsubscribeAutomationTrigger = pubsub.subscribe((envelope) => {
    if (envelope.kind !== 'conversation.updated' && envelope.kind !== 'timeline.event.created') {
      return
    }
    const queue = (promise: Promise<unknown>, label: string) =>
      promise.catch((error) =>
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, label)
      )

    if (envelope.kind === 'conversation.updated') {
      queue(
        queueStandardWebhookEvent({
          dbClients,
          jobQueue,
          workspaceId: envelope.workspaceId,
          eventType: 'conversation.updated',
          data: { conversation: envelope.conversation }
        }),
        'Could not queue conversation webhook'
      )
      return
    }

    const event = envelope.event
    const conversationId = safeParsePublicId('conversation', event.conversationId)
    const timelineEventId = safeParsePublicId('event', event.id)
    const shouldEchoToConnector =
      conversationId &&
      ['agent', 'ai_agent', 'system'].includes(event.actorType) &&
      event.eventType === 'message' &&
      event.visibility === 'public'
    if (shouldEchoToConnector) {
      queue(
        jobQueue.send(integrationJobNames.echoExternalMessage, {
          workspaceId: envelope.workspaceId,
          conversationId,
          actorType: event.actorType,
          eventType: event.eventType,
          visibility: event.visibility,
          bodyMarkdown: event.bodyMarkdown
        }),
        'Could not echo message to Slack/Discord'
      )
    }
    const triggers = new Set<string>(['timeline_event.created'])
    if (event.seqNum === 1) triggers.add('conversation.created')
    if (event.eventType === 'status_change') triggers.add('conversation.status_changed')
    if (event.channelMeta.aiEscalated === true) triggers.add('ai.escalated')
    if (event.eventType === 'sla_warning') triggers.add('sla.warning')
    if (event.eventType === 'sla_breach') triggers.add('sla.breached')

    for (const triggerType of triggers) {
      queue(
        jobQueue.send(automationJobNames.evaluateEvent, {
          workspaceId: envelope.workspaceId,
          triggerType,
          conversationId,
          timelineEventId
        }),
        'Could not queue workflow evaluation'
      )
    }

    const webhookTypes = new Set<string>(['timeline_event.created'])
    if (event.eventType === 'message') webhookTypes.add('message.created')
    if (event.seqNum === 1) webhookTypes.add('conversation.created')
    if (event.eventType === 'status_change') webhookTypes.add('conversation.status_changed')
    if (event.channelMeta.aiEscalated === true) webhookTypes.add('ai.escalated')
    if (event.eventType === 'sla_warning') webhookTypes.add('sla.warning')
    if (event.eventType === 'sla_breach') webhookTypes.add('sla.breached')
    if (event.eventType === 'issue_link') webhookTypes.add('issue.linked')
    if (event.eventType === 'csat_submitted') webhookTypes.add('csat.submitted')
    for (const eventType of webhookTypes) {
      queue(
        queueStandardWebhookEvent({
          dbClients,
          jobQueue,
          workspaceId: envelope.workspaceId,
          eventType: eventType as never,
          data: { event, conversationId: event.conversationId }
        }),
        'Could not queue standard webhook'
      )
    }
  })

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
      openapi({
        path: '/docs',
        provider: 'scalar',
        documentation: { info: { title: 'Subiza API', version: '1.0.0' } }
      })
    )
    .use(
      cors({
        origin: ({ headers }) => {
          const origin = headers.get('origin')
          if (!origin) return true
          return origin === env.APP_URL || origin === env.PLATFORM_URL || origin === env.ADMIN_URL
        },
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id']
      })
    )
    // Customer websites embed the widget cross-origin using Bearer tokens rather than cookies
    .onAfterHandle(({ request, set }) => {
      const pathname = new URL(request.url).pathname
      if (
        pathname.startsWith('/api/v1/widget/') ||
        pathname.startsWith('/widget/') ||
        pathname === '/api/v1/csat'
      ) {
        set.headers['Access-Control-Allow-Origin'] = '*'
        set.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
        set.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Range'
        set.headers['Access-Control-Expose-Headers'] =
          'Accept-Ranges, Content-Range, Content-Length'
      }
    })
    .options('/api/v1/widget/*', ({ set }) => {
      set.headers['Access-Control-Allow-Origin'] = '*'
      set.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
      set.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Range'
      set.headers['Access-Control-Expose-Headers'] = 'Accept-Ranges, Content-Range, Content-Length'
      return ''
    })
    .options('/api/v1/csat', ({ set }) => {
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
        const webHost = new URL(env.PLATFORM_URL).host.split(':')[0]?.toLowerCase()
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
    .use(createInstanceModule({ dbClients, env }))
    .use(createSetupModule({ dbClients, auth, keyConfig, env, logger }))
    .use(createWorkspacesModule({ dbClients, authPlugin, env, keyConfig }))
    .use(createWorkspaceInvitationsModule({ dbClients, authPlugin, env, logger }))
    .use(createPublicInvitationsModule({ dbClients, auth, authPlugin, logger }))
    .use(createContactsModule({ dbClients, authPlugin }))
    .use(
      createConversationsModule({
        dbClients,
        authPlugin,
        realtimeHub,
        env,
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
    .use(
      createWhatsappModule({
        dbClients,
        authPlugin,
        keyConfig,
        realtimeHub,
        storageDriver,
        env,
        logger
      })
    )
    .use(createAnalyticsModule({ dbClients, authPlugin }))
    .use(createEngagementModule({ dbClients, authPlugin, storageDriver, env }))
    .use(createAttachmentsModule({ dbClients, authPlugin, storageDriver, env }))
    .use(createKnowledgeModule({ dbClients, authPlugin, jobQueue, env }))
    .use(createAiModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
    .use(createAdminModule({ dbClients, authPlugin, keyConfig, env, jobQueue, pubsub }))
    .use(createMcpModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
    .use(createDeveloperModule({ dbClients, authPlugin, keyConfig, jobQueue, env }))
    .use(createAutomationModule({ dbClients, authPlugin, keyConfig, realtimeHub, jobQueue, env }))
    .use(createIntegrationsModule({ dbClients, authPlugin, keyConfig, realtimeHub }))
    .use(createDeveloperPublicApiModule({ dbClients, realtimeHub }))
    .use(createGitopsModule({ dbClients, keyConfig, jobQueue }))
    .use(createImportersModule({ dbClients, keyConfig, jobQueue }))
    .use(createIntegrationWebhooksModule({ dbClients, keyConfig, realtimeHub }))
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
        prefix: '/',
        // Dynamic mode registers GET /* in non-production, which shadows Better Auth's
        // GET endpoints. SPA history fallback is already handled by onError above.
        alwaysStatic: true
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
    // Migration imports are resumable pg-boss jobs: every entity upserts by external ID,
    // so a retried job continues instead of duplicating contacts or messages.
    await jobQueue.work(migrationJobNames.processImport, async (data) => {
      const job = data as { workspaceId: string; importId: string }
      await processMigrationImport({
        dbClients,
        keyConfig,
        jobQueue,
        workspaceId: job.workspaceId,
        importId: job.importId,
        allowlist: env.SUBIZA_SSRF_ALLOWLIST || undefined
      })
    })
    await jobQueue.work(knowledgeJobNames.articleIngest, async (data) => {
      const job = data as { workspaceId: string; articleId: string }
      await ingestKbArticle({
        dbClients,
        encryptionKey: env.SUBIZA_ENCRYPTION_KEY,
        env,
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
    await jobQueue.work(developerJobNames.webhookDeliver, async (data) => {
      const job = data as { workspaceId: string; deliveryId: string }
      await processWebhookDelivery({
        dbClients,
        jobQueue,
        keyConfig,
        allowlist: env.SUBIZA_SSRF_ALLOWLIST,
        workspaceId: job.workspaceId,
        deliveryId: job.deliveryId
      })
    })
    await jobQueue.work(integrationJobNames.echoExternalMessage, async (data) => {
      const job = data as {
        workspaceId: string
        conversationId: string
        actorType: string
        eventType: string
        visibility: string
        bodyMarkdown: string
      }
      await echoAgentMessageToExternalProviders({ dbClients, keyConfig, ...job })
    })
    const enqueueRecurring = async (name: string, intervalMs: number, delayMs: number) => {
      const fireAtMs = Date.now() + delayMs
      const singletonKey = `${name}-${Math.floor(fireAtMs / intervalMs)}`
      await jobQueue.send(
        name,
        {},
        { singletonKey, startAfter: Math.max(0, Math.ceil(delayMs / 1000)) }
      )
    }
    const rescheduling = async (name: string, intervalMs: number, run: () => Promise<void>) => {
      try {
        await run()
      } finally {
        // Keep operational rollups in pg-boss rather than process-local timers so multi-instance
        // deployments coordinate through Postgres and retries survive server restarts.
        await enqueueRecurring(name, intervalMs, intervalMs).catch((error) =>
          logger.warn(
            { err: error instanceof Error ? error.message : String(error) },
            `Failed to reschedule ${name}`
          )
        )
      }
    }
    await jobQueue.work(privacyJobNames.retentionSweep, async () => {
      await rescheduling(privacyJobNames.retentionSweep, 60 * 60 * 1000, async () => {
        await sweepRetention({ dbClients, storageDriver })
      })
    })
    await jobQueue.work(analyticsJobNames.rollupAll, async () => {
      await rescheduling(analyticsJobNames.rollupAll, 60_000, async () => {
        const rows = await dbClients.adminDb.query.workspaces.findMany()
        for (const workspace of rows)
          await rollupWorkspaceAnalytics({ dbClients, workspaceId: workspace.id })
      })
    })
    await jobQueue.work(automationJobNames.evaluateEvent, async (data) => {
      const job = data as {
        workspaceId: string
        triggerType: never
        conversationId?: string | null
        timelineEventId?: string | null
        manualMacro?: string
      }
      await executeWorkflowsForEvent({
        dbClients,
        realtimeHub,
        jobQueue,
        keyConfig,
        allowlist: env.SUBIZA_SSRF_ALLOWLIST,
        workspaceId: job.workspaceId,
        triggerType: job.triggerType,
        conversationId: job.conversationId,
        timelineEventId: job.timelineEventId,
        manualMacro: job.manualMacro
      })
    })
  }

  if (shouldRunKnowledgeWorker) {
    await jobQueue.send(
      privacyJobNames.retentionSweep,
      {},
      { singletonKey: `${privacyJobNames.retentionSweep}-bootstrap` }
    )
    await jobQueue.send(
      analyticsJobNames.rollupAll,
      {},
      { singletonKey: `${analyticsJobNames.rollupAll}-bootstrap` }
    )
  }

  const slaScanTimer = shouldRunKnowledgeWorker
    ? setInterval(() => {
        // Workspace scans are deliberately small and tenant-scoped; each iteration uses RLS.
        withWorkspaceScan().catch((error) =>
          logger.warn(
            { err: error instanceof Error ? error.message : String(error) },
            'SLA scan failed'
          )
        )
      }, 60_000)
    : null

  const discordPollTimer = shouldRunKnowledgeWorker
    ? setInterval(() => {
        pollAllDiscordConnections({
          dbClients,
          realtimeHub,
          keyConfig,
          onError: (error) =>
            logger.warn(
              { err: error instanceof Error ? error.message : String(error) },
              'Discord polling iteration failed'
            )
        }).catch((error) =>
          logger.warn(
            { err: error instanceof Error ? error.message : String(error) },
            'Discord polling scheduler failed'
          )
        )
      }, 30_000)
    : null

  async function withWorkspaceScan() {
    const rows = await dbClients.adminDb.query.workspaces.findMany()
    for (const workspace of rows)
      await scanSlaViolations({ dbClients, realtimeHub, workspaceId: workspace.id })
  }

  // Expose lifecycle cleanup on app stop
  const originalStop = app.stop.bind(app)
  app.stop = async (closeActiveConnections?: boolean) => {
    imapWorker?.stop()
    unsubscribePlatformCache()
    unsubscribeAiIngestionTrigger()
    unsubscribeAutomationTrigger()
    if (slaScanTimer) clearInterval(slaScanTimer)
    if (discordPollTimer) clearInterval(discordPollTimer)
    realtimeHub.close()
    await pubsub.close()
    await jobQueue.stop()
    return originalStop(closeActiveConnections)
  }

  return app
}

export type App = Awaited<ReturnType<typeof createApp>>
