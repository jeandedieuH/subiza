import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { openapi } from '@elysia/openapi'
import { staticPlugin } from '@elysia/static'
import type { SubizaAuth } from '@subiza/auth'
import { ImapPollingWorker } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia, inAotBuild, NotFound, ValidationError } from 'elysia'
import { loadEnterprisePlugins } from './libs/ee-loader'
import { entitlementJobNames, releaseOverQuotaConversations } from './libs/entitlements'
import { createMemoryJobQueue, PgBossJobQueue } from './libs/job-queue'
import type { AppLogger } from './libs/logger'
import { createObservability } from './libs/observability'
import { createInMemoryPubSub, createPostgresPubSub, createValkeyPubSub } from './libs/pubsub'
import { RealtimeHub } from './libs/realtime-hub'
import { createStorageDriver } from './libs/storage'
import { createAdminModule } from './modules/admin'
import { createAiModule } from './modules/ai'
import { createAiIntelligenceModule } from './modules/ai/intelligence-module'
import {
  extractContactMemoriesForConversation,
  sweepInactivePendingAiConversations,
  transcribeTimelineAttachment
} from './modules/ai/intelligence-workers'
import { aiJobNames } from './modules/ai/jobs'
import { mineFaqGapForConversation } from './modules/ai/kb-suggestions'
import { invalidatePlatformAiCache } from './modules/ai/managed-runtime'
import { evaluateMonitorsForConversation } from './modules/ai/monitors'
import { processAiTurn, queueAiTurn } from './modules/ai/service'
import {
  analyticsJobNames,
  createAnalyticsModule,
  rollupWorkspaceAnalytics
} from './modules/analytics'
import { createAttachmentsModule } from './modules/attachments'
import { createAutomationModule } from './modules/automation'
import {
  autoResolveIdleConversations,
  wakeExpiredSnoozedConversations
} from './modules/automation/inbox-operations-service'
import { automationJobNames } from './modules/automation/jobs'
import { executeWorkflowsForEvent, scanSlaViolations } from './modules/automation/service'
import { createChannelsModule } from './modules/channels'
import { createEmailOAuthModule } from './modules/channels/email-oauth'
import { createOmnichannelModule } from './modules/channels/omnichannel-module'
import {
  ingestInboundEmail,
  loadImapTargets,
  saveImapTargetState
} from './modules/channels/service'
import { createWhatsappModule } from './modules/channels/whatsapp-module'
import { createCompaniesModule } from './modules/companies'
import { createContactsModule } from './modules/contacts'
import { contactsJobNames, processContactCsvImport } from './modules/contacts/csv-import'
import { createConversationsModule } from './modules/conversations'
import { createDeveloperModule } from './modules/developer'
import { createHeadlessClientApiModule } from './modules/developer/client-api'
import { developerJobNames } from './modules/developer/jobs'
import { createDeveloperPublicApiModule } from './modules/developer/public-api'
import { createDeveloperCrmPublicApiModule } from './modules/developer/public-crm-api'
import { createDeveloperExpandedPublicApiModule } from './modules/developer/public-expanded-api'
import { processWebhookDelivery, queueStandardWebhookEvent } from './modules/developer/service'
import { createEngagementModule, privacyJobNames, sweepRetention } from './modules/engagement'
import { createGitopsModule } from './modules/gitops'
import { createHealthModule } from './modules/health'
import { createHelpCenterModule } from './modules/help-center'
import {
  consumePortalMagicLink,
  renderPortalLoginPage,
  requestPortalMagicLink,
  revokePortalSession
} from './modules/help-center/portal-auth'
import {
  invalidateHelpCenterCache,
  registerHelpCenterInvalidationPublisher,
  renderHelpCenter,
  resolvePortalContext,
  submitPublicArticleFeedback
} from './modules/help-center/service'
import { createImportersModule } from './modules/importers'
import { migrationJobNames } from './modules/importers/jobs'
import { processMigrationImport } from './modules/importers/service'
import { createIntegrationsModule } from './modules/integrations'
import { createIntegrationOAuthModule } from './modules/integrations/oauth'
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
import { createNotificationsModule } from './modules/notifications'
import { createRealtimeModule } from './modules/realtime'
import { createInstanceModule, createSetupModule } from './modules/setup'
import { createWidgetModule } from './modules/widget'
import { createWorkspacesModule } from './modules/workspaces'
import { createAuthPlugin, resolveActiveImpersonationSession } from './plugins/auth'
import { createCorsPlugin } from './plugins/cors'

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
  // AOT builds evaluate the entry module to capture routes. Register the exact same
  // route table, but skip external connections, workers, and cleanup timers.
  const aotBuild = inAotBuild()
  const authPlugin = createAuthPlugin({ auth, dbClients, env })
  const keyConfig = {
    currentKeyHex: env.SUBIZA_ENCRYPTION_KEY,
    currentVersion: env.SUBIZA_ENCRYPTION_KEY_VERSION,
    previousKeysRaw: env.SUBIZA_ENCRYPTION_KEYS_PREVIOUS
  }

  const storageDriver = createStorageDriver(env)
  const pubsub =
    aotBuild || env.NODE_ENV === 'test'
      ? createInMemoryPubSub()
      : env.PUBSUB_DRIVER === 'valkey'
        ? createValkeyPubSub({ url: env.VALKEY_URL, logger })
        : createPostgresPubSub({
            connectionString: env.DATABASE_URL,
            dbClients,
            logger
          })
  if (!aotBuild) await pubsub.start()
  const realtimeHub = new RealtimeHub(pubsub, { scheduleCleanup: !aotBuild })
  const jobQueue =
    aotBuild || env.NODE_ENV === 'test'
      ? createMemoryJobQueue()
      : new PgBossJobQueue({ connectionString: env.DATABASE_ADMIN_URL ?? env.DATABASE_URL, logger })
  if (!aotBuild) await jobQueue.start()

  registerHelpCenterInvalidationPublisher((workspaceId) => {
    pubsub
      .publish({
        kind: 'help_center.invalidated',
        workspaceId,
        updatedAt: new Date().toISOString()
      })
      .catch(() => {})
  })

  const unsubscribePlatformCache = pubsub.subscribe((envelope) => {
    if (envelope.kind === 'platform.ai.config.updated') {
      invalidatePlatformAiCache()
    } else if (envelope.kind === 'help_center.invalidated') {
      invalidateHelpCenterCache(envelope.workspaceId, { broadcast: false })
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
          eventId: `conv_upd:${envelope.conversation.id}:${envelope.conversation.updatedAt}`,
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
        jobQueue.send(
          integrationJobNames.echoExternalMessage,
          {
            workspaceId: envelope.workspaceId,
            conversationId,
            actorType: event.actorType,
            eventType: event.eventType,
            visibility: event.visibility,
            timelineEventId,
            bodyMarkdown: event.bodyMarkdown
          },
          { singletonKey: `echo:${timelineEventId ?? event.id}` }
        ),
        'Could not echo message to Slack/Discord'
      )
    }

    const isWorkflowOrigin = event.channelMeta.workflowOrigin === true
    const workflowDepth = Number(event.channelMeta.workflowDepth ?? 0)
    if (!isWorkflowOrigin && workflowDepth < 2) {
      const triggers = new Set<string>(['timeline_event.created'])
      if (event.channelMeta.isConversationCreated === true) triggers.add('conversation.created')
      if (event.interactivePayload?.kind === 'form_submission') triggers.add('form.submitted')
      if (event.eventType === 'status_change') triggers.add('conversation.status_changed')
      if (event.channelMeta.aiEscalated === true) triggers.add('ai.escalated')
      if (event.eventType === 'sla_warning') triggers.add('sla.warning')
      if (event.eventType === 'sla_breach') triggers.add('sla.breached')

      for (const triggerType of triggers) {
        queue(
          jobQueue.send(
            automationJobNames.evaluateEvent,
            {
              workspaceId: envelope.workspaceId,
              triggerType,
              conversationId,
              timelineEventId
            },
            { singletonKey: `wf:${triggerType}:${timelineEventId ?? event.id}` }
          ),
          'Could not queue workflow evaluation'
        )
      }
    }

    const webhookTypes = new Set<string>(['timeline_event.created'])
    if (event.eventType === 'message') webhookTypes.add('message.created')
    if (event.channelMeta.isConversationCreated === true) webhookTypes.add('conversation.created')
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
          eventId: timelineEventId ?? event.id,
          data: { event, conversationId: event.conversationId }
        }),
        'Could not queue standard webhook'
      )
    }
  })

  const unsubscribeAiIngestionTrigger = pubsub.subscribe((envelope) => {
    if (envelope.kind !== 'timeline.event.created') return

    const conversationId = safeParsePublicId('conversation', envelope.event.conversationId)
    if (!conversationId) return

    const eventUuid = safeParsePublicId('event', envelope.event.id)
    if (
      eventUuid &&
      Array.isArray(envelope.event.attachments) &&
      envelope.event.attachments.some((att) => att.mimeType.startsWith('audio/'))
    ) {
      jobQueue
        .send(
          aiJobNames.transcribeAttachment,
          { workspaceId: envelope.workspaceId, timelineEventId: eventUuid },
          { singletonKey: `transcribe:${eventUuid}` }
        )
        .catch(() => undefined)
    }

    if (envelope.event.actorType !== 'contact' || envelope.event.eventType !== 'message') {
      return
    }

    queueAiTurn({
      jobQueue,
      dbClients,
      workspaceId: envelope.workspaceId,
      conversationId
    }).catch((error) =>
      logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'Could not queue autonomous AI turn'
      )
    )

    jobQueue
      .send(
        aiJobNames.evaluateMonitors,
        { workspaceId: envelope.workspaceId, conversationId },
        { singletonKey: `monitors:${conversationId}` }
      )
      .catch(() => undefined)
  })

  // Pre-built Vite Agent Inbox SPA & Shadow DOM Widget locations in production mode
  const platformDistDir = resolve(import.meta.dir, '../../platform/dist')
  const indexHtmlPath = resolve(platformDistDir, 'index.html')
  const hasPlatformDist = existsSync(indexHtmlPath)
  const widgetDistDir = resolve(import.meta.dir, '../../widget/dist')
  const hasWidgetDist = existsSync(widgetDistDir)

  const roles = env.SUBIZA_ROLE.split(',').map((r) => r.trim().toLowerCase())
  const serveHttp =
    roles.includes('all') || roles.includes('api') || roles.includes('web') || roles.includes('ws')
  const observability = createObservability({ env, logger })

  const baseApp = new Elysia({ name: 'subiza-app' })
  if (env.NODE_ENV !== 'production' || env.SUBIZA_EXPOSE_DOCS) {
    baseApp.use(
      openapi({
        path: '/docs',
        provider: 'scalar',
        documentation: {
          info: {
            title: 'Subiza API',
            version: '1.0.0',
            description:
              'Workspace inbox, CRM, omnichannel, automation, and public REST APIs. Public API endpoints accept Bearer szk_ workspace keys.'
          },
          components: {
            securitySchemes: {
              bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'szk_' }
            }
          },
          security: [{ bearerAuth: [] }],
          tags: [
            { name: 'Public API', description: 'Workspace API-key endpoints under /api/v1/public' },
            { name: 'Platform', description: 'Session-authenticated product APIs' },
            { name: 'Webhooks', description: 'Inbound provider webhook endpoints' }
          ]
        }
      })
    )
  }

  const coreApp = baseApp
    .use(createCorsPlugin({ env }))
    .onAfterHandle(({ request, set }) => {
      const ctx = observability.startRequest(request)
      set.headers['x-request-id'] = ctx.requestId
      const resolvedStatus = typeof set.status === 'number' ? set.status : 200
      observability.finishRequest(request, resolvedStatus)
    })
    .onBeforeHandle(async ({ request, status }) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return
      const pathname = new URL(request.url).pathname
      if (!pathname.startsWith('/api/v1/') || pathname.startsWith('/api/v1/admin/impersonation/')) {
        return
      }
      const impSession = await resolveActiveImpersonationSession({ dbClients, request })
      if (impSession?.readOnly) {
        return status(403, { error: 'Impersonation session is read-only' })
      }
    })
    .onRequest(async ({ request, set }) => {
      const ctx = observability.startRequest(request)
      set.headers['x-request-id'] = ctx.requestId
      if (
        !serveHttp ||
        (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'POST')
      ) {
        return
      }
      const pathname = new URL(request.url).pathname
      if (
        pathname.startsWith('/api/') ||
        pathname.startsWith('/health/') ||
        pathname === '/metrics' ||
        pathname.startsWith('/widget/') ||
        pathname.startsWith('/ws/') ||
        pathname.startsWith('/help/') ||
        pathname.startsWith('/assets/') ||
        pathname.startsWith('/docs')
      ) {
        return
      }
      const host = request.headers.get('host')?.split(':')[0]?.toLowerCase()
      const appHost = new URL(env.APP_URL).host.split(':')[0]?.toLowerCase()
      const webHost = new URL(env.PLATFORM_URL).host.split(':')[0]?.toLowerCase()
      const adminHost = new URL(env.ADMIN_URL).host.split(':')[0]?.toLowerCase()
      if (!host || host === appHost || host === webHost || host === adminHost) return

      // Handle custom-domain POST feedback and portal magic-link auth routes.
      if (request.method === 'POST') {
        const feedbackMatch = /^\/articles\/([^/]+)\/feedback$/.exec(pathname)
        if (feedbackMatch?.[1]) {
          const form = await request.formData().catch(() => null)
          const helpful = form?.get('helpful') === 'true'
          const ok = await submitPublicArticleFeedback({
            dbClients,
            env,
            auth,
            request,
            workspaceSlug: host,
            byDomain: true,
            articleSlug: feedbackMatch[1],
            helpful,
            comment:
              typeof form?.get('comment') === 'string' ? String(form.get('comment')) : undefined
          })
          return new Response(null, {
            status: ok ? 303 : 404,
            headers: {
              'x-request-id': ctx.requestId,
              location: `/articles/${feedbackMatch[1]}`
            }
          })
        }
        if (pathname === '/portal-auth/request') {
          const context = await resolvePortalContext(dbClients, host, true)
          if (!context) return new Response('Portal not found', { status: 404 })
          const form = await request.formData().catch(() => null)
          const email = typeof form?.get('email') === 'string' ? String(form.get('email')) : ''
          const nextPath = typeof form?.get('next') === 'string' ? String(form.get('next')) : '/'
          const reqUrl = new URL(request.url)
          await requestPortalMagicLink({
            dbClients,
            env,
            logger,
            workspaceId: context.workspace.id,
            portalId: context.portal?.id ?? null,
            email,
            originUrl: `${reqUrl.protocol}//${reqUrl.host}`,
            basePath: '',
            nextPath
          })
          return new Response(
            renderPortalLoginPage({
              title: context.portal?.name ?? `${context.workspace.name} Help Center`,
              homeHref: '/',
              basePath: '',
              logoUrl: context.portal?.logoUrl ?? context.workspace.logoUrl,
              brandColor:
                context.portal?.brandColor ?? context.workspace.settingsJson?.brandColor ?? null,
              message:
                'If your email has access to this portal, we sent a one-time sign-in link. Check your inbox.'
            }),
            {
              status: 200,
              headers: {
                'x-request-id': ctx.requestId,
                'content-type': 'text/html; charset=utf-8'
              }
            }
          )
        }
        if (pathname === '/portal-auth/logout') {
          const clearCookie = await revokePortalSession({ dbClients, request })
          return new Response(null, {
            status: 303,
            headers: {
              'x-request-id': ctx.requestId,
              Location: '/',
              'Set-Cookie': clearCookie
            }
          })
        }
        return
      }

      if (pathname === '/portal-auth/verify') {
        const context = await resolvePortalContext(dbClients, host, true)
        if (!context) return new Response('Portal not found', { status: 404 })
        const reqUrl = new URL(request.url)
        const token = reqUrl.searchParams.get('token') ?? ''
        const consumed = await consumePortalMagicLink({
          dbClients,
          token,
          workspaceId: context.workspace.id,
          portalId: context.portal?.id ?? null,
          isSecure: reqUrl.protocol === 'https:',
          fallbackPath: '/'
        })
        if (!consumed.ok) {
          return new Response(
            renderPortalLoginPage({
              title: context.portal?.name ?? `${context.workspace.name} Help Center`,
              homeHref: '/',
              basePath: '',
              error: consumed.error
            }),
            {
              status: 401,
              headers: {
                'x-request-id': ctx.requestId,
                'content-type': 'text/html; charset=utf-8'
              }
            }
          )
        }
        return new Response(null, {
          status: 302,
          headers: {
            'x-request-id': ctx.requestId,
            Location: consumed.redirectTo,
            'Set-Cookie': consumed.setCookie
          }
        })
      }
      const result = await renderHelpCenter({
        auth,
        dbClients,
        request,
        workspaceKey: host,
        byDomain: true,
        env
      })
      observability.finishRequest(request, result.status)
      if (result.status === 304) {
        return new Response(null, {
          status: 304,
          headers: {
            'x-request-id': ctx.requestId,
            ...(result.etag ? { etag: result.etag } : {}),
            ...(result.cacheControl ? { 'cache-control': result.cacheControl } : {}),
            ...(result.vary ? { vary: result.vary } : {})
          }
        })
      }
      if (result.status !== 404) {
        return new Response(result.body, {
          status: result.status,
          headers: {
            'x-request-id': ctx.requestId,
            'content-type': result.contentType ?? 'text/html; charset=utf-8',
            ...(result.etag ? { etag: result.etag } : {}),
            ...(result.cacheControl ? { 'cache-control': result.cacheControl } : {}),
            ...(result.vary ? { vary: result.vary } : {})
          }
        })
      }
      return new Response(result.body, {
        status: 404,
        headers: {
          'x-request-id': ctx.requestId,
          'content-type': 'text/html; charset=utf-8'
        }
      })
    })
    // Error dispatch must stay a single untyped hook. Typed hooks (`onError(ValidationError, …)`)
    // wrap the handler in Elysia's `createErrorEventHandler` closure, which passes the whole
    // context object through — Elysia's static analysis (sucrose) then conservatively assumes
    // `body` is read and parses the request body for every route in scope. That consumed the
    // stream before pass-through handlers (Better Auth at /api/auth/*, raw-body webhooks) could
    // read it, surfacing as `TypeError: Body is disturbed or locked` (ERR_BODY_ALREADY_USED).
    .onError(async ({ error, request, set, status }) => {
      const ctx = observability.startRequest(request)
      set.headers['x-request-id'] = ctx.requestId

      if (error instanceof ValidationError) {
        observability.finishRequest(request, 422)
        return status(422, {
          error: 'Validation failed',
          details: error.message
        })
      }

      if (error instanceof NotFound) {
        if (!serveHttp) {
          observability.finishRequest(request, 404)
          return status(404, { error: 'Not found' })
        }
        const pathname = new URL(request.url).pathname
        if (
          request.method === 'GET' &&
          !pathname.startsWith('/api/') &&
          !pathname.startsWith('/health/') &&
          pathname !== '/metrics' &&
          !pathname.startsWith('/widget/') &&
          !pathname.startsWith('/ws/') &&
          !pathname.startsWith('/help/') &&
          hasPlatformDist
        ) {
          observability.finishRequest(request, 200)
          return Bun.file(indexHtmlPath)
        }
        observability.finishRequest(request, 404)
        return status(404, { error: 'Not found' })
      }

      observability.finishRequest(request, 500)
      logger.error(
        {
          requestId: ctx.requestId,
          err: error instanceof Error ? error.message : String(error),
          method: request.method,
          path: new URL(request.url).pathname
        },
        'Unhandled request error'
      )

      return status(500, { error: 'Internal server error' })
    })
    .use(createHealthModule({ dbClients, pubsub, env }))
    .get('/metrics', ({ request, set }) => {
      if (!observability.isMetricsAuthorized(request)) {
        return new Response(JSON.stringify({ error: 'Unauthorized metrics request' }), {
          status: 401,
          headers: { 'content-type': 'application/json; charset=utf-8' }
        })
      }
      set.headers['content-type'] = 'text/plain; version=0.0.4; charset=utf-8'
      return observability.renderPrometheusMetrics()
    })

  // The module chain is grouped into intermediate consts so TypeScript caches each
  // segment's type instantiation instead of nesting them ever deeper — a single
  // fluent chain here trips TS2589 (excessively deep instantiation) as route count grows.
  const mountHttpApp = () => {
    // Register Better Auth as explicit routes instead of a root-mounted wildcard fetch
    // handler. The production SPA fallback also owns a GET wildcard, and Elysia cannot
    // use route specificity to prefer an opaque mounted handler over that fallback.
    const forwardAuthRequest = ({ request }: { request: Request }) => auth.handler(request)
    const identityAndCrmModules = coreApp
      .get('/api/auth/*', forwardAuthRequest)
      .post('/api/auth/*', forwardAuthRequest)
      .put('/api/auth/*', forwardAuthRequest)
      .patch('/api/auth/*', forwardAuthRequest)
      .delete('/api/auth/*', forwardAuthRequest)
      .options('/api/auth/*', forwardAuthRequest)
      .use(createInstanceModule({ dbClients, env }))
      .use(createSetupModule({ dbClients, auth, keyConfig, env, logger }))
      .use(createWorkspacesModule({ dbClients, authPlugin, env, keyConfig, storageDriver }))
      .use(createWorkspaceInvitationsModule({ dbClients, authPlugin, env, logger }))
      .use(createPublicInvitationsModule({ dbClients, auth, authPlugin, env, logger }))
      .use(createContactsModule({ dbClients, authPlugin, jobQueue, storageDriver, realtimeHub }))
      .use(createCompaniesModule({ dbClients, authPlugin, jobQueue }))

    const messagingModules = identityAndCrmModules
      .use(
        createConversationsModule({
          dbClients,
          authPlugin,
          realtimeHub,
          jobQueue,
          env,
          logger,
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
      .use(createOmnichannelModule({ dbClients, authPlugin, keyConfig, realtimeHub, env }))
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
      .use(createEngagementModule({ dbClients, authPlugin, storageDriver, realtimeHub, env }))
      .use(createAttachmentsModule({ dbClients, authPlugin, storageDriver, env }))
      .use(
        createKnowledgeModule({
          dbClients,
          auth,
          authPlugin,
          jobQueue,
          env,
          keyConfig,
          realtimeHub,
          storageDriver
        })
      )

    const platformModules = messagingModules
      .use(createAiModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
      .use(createAdminModule({ dbClients, authPlugin, keyConfig, env, jobQueue, pubsub }))
      .use(createMcpModule({ dbClients, authPlugin, realtimeHub, jobQueue, keyConfig, env }))
      .use(createDeveloperModule({ dbClients, authPlugin, keyConfig, jobQueue, env }))
      .use(
        createAutomationModule({
          dbClients,
          authPlugin,
          keyConfig,
          realtimeHub,
          jobQueue,
          storageDriver,
          env
        })
      )
      .use(createNotificationsModule({ dbClients, authPlugin, realtimeHub, env }))
      .use(createIntegrationsModule({ dbClients, authPlugin, keyConfig, realtimeHub, env }))
      .use(createDeveloperPublicApiModule({ dbClients, realtimeHub }))
      .use(createGitopsModule({ dbClients, keyConfig, jobQueue, env }))
      .use(createImportersModule({ dbClients, keyConfig, jobQueue }))
      .use(createIntegrationWebhooksModule({ dbClients, keyConfig, realtimeHub, env }))
      .use(createHelpCenterModule({ dbClients, auth, env }))
      .use(createWidgetModule({ dbClients, env, keyConfig, realtimeHub, jobQueue, storageDriver }))
      .use(createRealtimeModule({ dbClients, auth, env, realtimeHub }))

    return platformModules
  }

  // Worker-only nodes still skip registering HTTP routes at runtime while preserving the
  // full Elysia route type on `App` for Eden Treaty clients.
  const app = (serveHttp ? mountHttpApp() : coreApp) as ReturnType<typeof mountHttpApp>

  const enterpriseWorkersEnabled =
    !aotBuild && enableWorkers && (roles.includes('all') || roles.includes('worker'))
  await loadEnterprisePlugins({
    app,
    dbClients,
    auth,
    authPlugin,
    keyConfig,
    env,
    jobQueue,
    licenseKey: env.SUBIZA_LICENSE_KEY,
    logger,
    registerWorkers: enterpriseWorkersEnabled
  })

  if (serveHttp) {
    // These expansion routers are mounted after the typed root-app boundary. Runtime behavior
    // is identical, while keeping the already-large Eden route type below TS2589.
    app.use(createEmailOAuthModule({ dbClients, authPlugin, keyConfig, env }) as never)
    app.use(createIntegrationOAuthModule({ dbClients, authPlugin, keyConfig, env }) as never)
    app.use(createDeveloperCrmPublicApiModule({ dbClients, env }) as never)
    app.use(
      createDeveloperExpandedPublicApiModule({
        dbClients,
        keyConfig,
        jobQueue,
        storageDriver,
        env
      }) as never
    )
    app.use(createHeadlessClientApiModule({ dbClients, env, realtimeHub }) as never)
    app.use(
      createAiIntelligenceModule({
        dbClients,
        authPlugin,
        realtimeHub,
        jobQueue,
        keyConfig,
        env
      }) as never
    )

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
      // SPA history fallback: serve the app shell for GETs that no route matched so
      // deep links (e.g. refresh on /inbox/...) boot the client router. The onError
      // handler never sees these because the static plugin answers 404s itself.
      // Exact and dynamic routes take precedence over this wildcard in Elysia's router,
      // so API/auth/widget/help-center endpoints are unaffected. Asset-looking paths
      // must keep 404ing — serving HTML for a missing JS/CSS file breaks mime types.
      app.get('/*', async ({ request, status }) => {
        const pathname = new URL(request.url).pathname
        if (
          pathname.startsWith('/api/') ||
          pathname.startsWith('/health/') ||
          pathname === '/metrics' ||
          pathname.startsWith('/widget/') ||
          pathname.startsWith('/ws/') ||
          pathname.startsWith('/help/') ||
          pathname.startsWith('/assets/') ||
          pathname.startsWith('/docs')
        ) {
          // Several collection routers canonically register `prefix + '/'`. Once this
          // SPA wildcard exists, Elysia no longer applies its implicit slash tolerance,
          // so retry API GETs once with a trailing slash before declaring them missing.
          if (pathname.startsWith('/api/') && !pathname.endsWith('/')) {
            const retryUrl = new URL(request.url)
            retryUrl.pathname = `${pathname}/`
            const retryResponse = await app.handle(
              new Request(retryUrl.toString(), { method: request.method, headers: request.headers })
            )
            if (retryResponse.status !== 404) return retryResponse
          }
          return status(404, { error: 'Not found' })
        }
        return Bun.file(indexHtmlPath)
      })
    }
  }
  const shouldRunImapWorker =
    !aotBuild && enableWorkers && (roles.includes('all') || roles.includes('worker'))
  const imapWorker = shouldRunImapWorker
    ? new ImapPollingWorker({
        loadTargets: () => loadImapTargets({ dbClients, keyConfig, env }),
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
    !aotBuild && enableWorkers && (roles.includes('all') || roles.includes('worker'))
  if (shouldRunKnowledgeWorker) {
    // Migration imports are resumable pg-boss jobs: every entity upserts by external ID,
    // so a retried job continues instead of duplicating contacts or messages.
    await jobQueue.work(contactsJobNames.csvImport, async (data) => {
      const job = data as { workspaceId: string; jobId: string }
      await processContactCsvImport({
        dbClients,
        storageDriver,
        workspaceId: job.workspaceId,
        jobId: job.jobId
      })
    })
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
        keyConfig,
        env,
        workspaceId: job.workspaceId,
        articleId: job.articleId
      })
    })
    await jobQueue.work(knowledgeJobNames.sourceSync, async (data) => {
      const job = data as { workspaceId: string; sourceId: string }
      await syncKbSource({
        dbClients,
        keyConfig,
        env,
        jobQueue,
        workspaceId: job.workspaceId,
        sourceId: job.sourceId
      })
    })
    await jobQueue.work(knowledgeJobNames.reindex, async (data) => {
      const job = data as { workspaceId: string; jobId: string }
      await processKbReindexJob({
        dbClients,
        keyConfig,
        env,
        workspaceId: job.workspaceId,
        jobId: job.jobId
      })
    })
    await jobQueue.work(aiJobNames.processTurn, async (data) => {
      const job = data as {
        workspaceId: string
        conversationId: string
        aiAgentId?: string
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
        aiAgentId: job.aiAgentId,
        continuationApprovalId: job.continuationApprovalId
      })
    })
    await jobQueue.work(aiJobNames.transcribeAttachment, async (data) => {
      const job = data as { workspaceId: string; timelineEventId: string }
      await transcribeTimelineAttachment({
        dbClients,
        realtimeHub,
        keyConfig,
        env,
        storageDriver,
        workspaceId: job.workspaceId,
        timelineEventId: job.timelineEventId
      })
    })
    await jobQueue.work(aiJobNames.extractMemories, async (data) => {
      const job = data as { workspaceId: string; conversationId: string }
      await extractContactMemoriesForConversation({
        dbClients,
        keyConfig,
        env,
        workspaceId: job.workspaceId,
        conversationId: job.conversationId
      })
    })
    await jobQueue.work(aiJobNames.mineFaqGaps, async (data) => {
      const job = data as { workspaceId: string; conversationId: string }
      await mineFaqGapForConversation({
        dbClients,
        keyConfig,
        env,
        workspaceId: job.workspaceId,
        conversationId: job.conversationId
      })
    })
    await jobQueue.work(aiJobNames.evaluateMonitors, async (data) => {
      const job = data as { workspaceId: string; conversationId: string }
      await evaluateMonitorsForConversation({
        dbClients,
        keyConfig,
        env,
        workspaceId: job.workspaceId,
        conversationId: job.conversationId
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
        timelineEventId?: string
        bodyMarkdown: string
      }
      await echoAgentMessageToExternalProviders({
        dbClients,
        keyConfig,
        realtimeHub,
        env,
        logger,
        ...job
      })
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
        env,
        storageDriver,
        allowlist: env.SUBIZA_SSRF_ALLOWLIST,
        workspaceId: job.workspaceId,
        triggerType: job.triggerType,
        conversationId: job.conversationId,
        timelineEventId: job.timelineEventId,
        manualMacro: job.manualMacro
      })
    })
    await jobQueue.work(automationJobNames.slaScan, async () => {
      await rescheduling(automationJobNames.slaScan, 60_000, async () => {
        const rows = await dbClients.adminDb.query.workspaces.findMany()
        for (const workspace of rows) {
          await scanSlaViolations({ dbClients, realtimeHub, env, workspaceId: workspace.id })
        }
      })
    })
    await jobQueue.work(automationJobNames.snoozeWake, async () => {
      await rescheduling(automationJobNames.snoozeWake, 60_000, async () => {
        const rows = await dbClients.adminDb.query.workspaces.findMany()
        for (const workspace of rows) {
          await wakeExpiredSnoozedConversations({
            dbClients,
            realtimeHub,
            env,
            logger,
            workspaceId: workspace.id
          })
        }
      })
    })
    await jobQueue.work(automationJobNames.autoResolve, async () => {
      await rescheduling(automationJobNames.autoResolve, 300_000, async () => {
        const rows = await dbClients.adminDb.query.workspaces.findMany()
        for (const workspace of rows) {
          await autoResolveIdleConversations({
            dbClients,
            realtimeHub,
            workspaceId: workspace.id
          })
        }
      })
    })
    await jobQueue.work(aiJobNames.inactivitySweep, async () => {
      await rescheduling(aiJobNames.inactivitySweep, 300_000, async () => {
        await sweepInactivePendingAiConversations({
          dbClients,
          realtimeHub,
          keyConfig,
          env
        })
      })
    })
    await jobQueue.work(entitlementJobNames.releaseOverQuota, async () => {
      await rescheduling(entitlementJobNames.releaseOverQuota, 60_000, async () => {
        const rows = await dbClients.adminDb.query.workspaces.findMany()
        for (const workspace of rows) {
          await releaseOverQuotaConversations({ dbClients, env, workspaceId: workspace.id })
        }
      })
    })
    await jobQueue.work(integrationJobNames.discordPoll, async () => {
      await rescheduling(integrationJobNames.discordPoll, 30_000, async () => {
        await pollAllDiscordConnections({
          env,
          dbClients,
          realtimeHub,
          keyConfig,
          onError: (error) =>
            logger.warn(
              { err: error instanceof Error ? error.message : String(error) },
              'Discord polling iteration failed'
            )
        })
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
    await jobQueue.send(
      automationJobNames.slaScan,
      {},
      { singletonKey: `${automationJobNames.slaScan}-bootstrap` }
    )
    await jobQueue.send(
      automationJobNames.snoozeWake,
      {},
      { singletonKey: `${automationJobNames.snoozeWake}-bootstrap` }
    )
    await jobQueue.send(
      automationJobNames.autoResolve,
      {},
      { singletonKey: `${automationJobNames.autoResolve}-bootstrap` }
    )
    await jobQueue.send(
      entitlementJobNames.releaseOverQuota,
      {},
      { singletonKey: `${entitlementJobNames.releaseOverQuota}-bootstrap` }
    )
    await jobQueue.send(
      integrationJobNames.discordPoll,
      {},
      { singletonKey: `${integrationJobNames.discordPoll}-bootstrap` }
    )
    await jobQueue.send(
      aiJobNames.inactivitySweep,
      {},
      { singletonKey: `${aiJobNames.inactivitySweep}-bootstrap` }
    )
  }

  // Expose lifecycle cleanup on app stop
  const originalStop = app.stop.bind(app)
  app.stop = async (closeActiveConnections?: boolean) => {
    imapWorker?.stop()
    unsubscribePlatformCache()
    unsubscribeAiIngestionTrigger()
    unsubscribeAutomationTrigger()
    realtimeHub.close()
    await pubsub.close()
    await jobQueue.stop()
    return originalStop(closeActiveConnections)
  }

  return app
}

export type App = Awaited<ReturnType<typeof createApp>>
