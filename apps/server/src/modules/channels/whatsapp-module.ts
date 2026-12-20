import { timingSafeEqual } from 'node:crypto'
import type { KeyRingConfig } from '@subiza/auth'
import {
  createWhatsAppCloudClient,
  parseWhatsAppWebhookPayload,
  verifyWhatsAppSignature
} from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  createWhatsappConnectionInputSchema,
  flexibleIdSchema,
  isValidUuid,
  safeParsePublicId,
  whatsappConnectionSummarySchema,
  whatsappTemplateSchema
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import {
  createWhatsappConnection,
  deleteWhatsappConnection,
  findWhatsappWebhookConfigs,
  ingestInboundWhatsappMessage,
  listWhatsappConnections,
  listWhatsappTemplates,
  syncWhatsappTemplates,
  updateWhatsappMessageStatuses
} from './whatsapp'

export const whatsappJobNames = {
  echoOutbound: 'channels.whatsapp.echo-outbound'
} as const

function parseWorkspaceRouteId(value: unknown) {
  if (typeof value !== 'string') return null
  return safeParsePublicId('workspace', value) ?? (isValidUuid(value) ? value.toLowerCase() : null)
}

const model = {
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  connectionParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    connectionId: flexibleIdSchema('channelConnection')
  }),
  error: z.object({ error: z.string() }),
  listResponse: z.object({ connections: z.array(whatsappConnectionSummarySchema) }),
  createResponse: z.object({ connection: whatsappConnectionSummarySchema }),
  templatesResponse: z.object({ templates: z.array(whatsappTemplateSchema) }),
  syncResponse: z.object({ synced: z.number().int() }),
  ack: z.object({ ok: z.boolean(), deduplicated: z.boolean().optional() })
}

export function createWhatsappModule({
  dbClients,
  authPlugin,
  keyConfig,
  realtimeHub,
  storageDriver,
  env,
  logger
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  storageDriver: StorageDriver
  env: AppEnv
  logger: AppLogger
}) {
  const adminRoutes = new Elysia({
    name: 'module:whatsapp:admin',
    prefix: '/api/v1/workspaces/:workspaceId/channels/whatsapp'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: model.workspaceParams,
        response: { 200: model.listResponse, 401: model.error, 403: model.error }
      },
      async ({ params, user, status }) => {
        const result = await listWhatsappConnections({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/',
      {
        requireAuth: true,
        params: model.workspaceParams,
        body: createWhatsappConnectionInputSchema,
        response: {
          201: model.createResponse,
          401: model.error,
          403: model.error,
          422: model.error
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createWhatsappConnection({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          name: body.name,
          config: body.config
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/:connectionId/templates',
      {
        requireAuth: true,
        params: model.connectionParams,
        response: {
          200: model.templatesResponse,
          401: model.error,
          403: model.error,
          404: model.error
        }
      },
      async ({ params, user, status }) => {
        const result = await listWhatsappTemplates({
          dbClients,
          workspaceId: params.workspaceId,
          connectionId: params.connectionId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:connectionId/templates/sync',
      {
        requireAuth: true,
        params: model.connectionParams,
        response: { 200: model.syncResponse, 401: model.error, 403: model.error, 404: model.error }
      },
      async ({ params, user, status }) => {
        const result = await syncWhatsappTemplates({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          connectionId: params.connectionId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:connectionId',
      {
        requireAuth: true,
        params: model.connectionParams,
        response: {
          200: z.object({ deleted: z.boolean() }),
          401: model.error,
          403: model.error,
          404: model.error
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteWhatsappConnection({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          connectionId: params.connectionId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )

  const webhookRoutes = new Elysia({
    name: 'module:whatsapp:webhook',
    prefix: '/api/v1/webhooks/whatsapp'
  })
    .get('/:workspaceId', async ({ params, query, status }) => {
      const workspaceId = parseWorkspaceRouteId(params.workspaceId)
      if (!workspaceId) return status(404, { error: 'WhatsApp webhook workspace not found' })
      const configs = await findWhatsappWebhookConfigs({ dbClients, keyConfig, workspaceId })
      const verifyToken =
        typeof query['hub.verify_token'] === 'string' ? query['hub.verify_token'] : ''
      const challenge = typeof query['hub.challenge'] === 'string' ? query['hub.challenge'] : ''
      const providedBuf = Buffer.from(verifyToken, 'utf8')
      const matches = configs.some(({ config }) => {
        if (!config.webhookVerifyToken || providedBuf.length === 0) return false
        const expectedBuf = Buffer.from(config.webhookVerifyToken, 'utf8')
        return (
          providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf)
        )
      })
      if (!matches || !challenge)
        return status(403, { error: 'WhatsApp webhook verification failed' })
      return new Response(challenge, { headers: { 'content-type': 'text/plain' } })
    })
    .post(
      '/:workspaceId',
      {
        parse: 'none',
        response: { 200: model.ack, 401: model.error, 404: model.error }
      },
      async ({ params, request, status }) => {
        const rawBody = await request.text()
        const signature = request.headers.get('x-hub-signature-256')
        const workspaceId = parseWorkspaceRouteId(params.workspaceId)
        if (!workspaceId) return status(404, { error: 'WhatsApp webhook workspace not found' })
        const configs = await findWhatsappWebhookConfigs({
          dbClients,
          keyConfig,
          workspaceId
        })
        const verified = configs.find(({ config }) =>
          verifyWhatsAppSignature({
            appSecret: config.appSecret,
            rawBody,
            signatureHeader: signature
          })
        )
        if (!verified) return status(401, { error: 'WhatsApp signature verification failed' })

        let payload: unknown = null
        try {
          payload = JSON.parse(rawBody)
        } catch {
          return status(401, { error: 'Invalid WhatsApp webhook JSON' })
        }
        const normalized = parseWhatsAppWebhookPayload(payload)
        const client = createWhatsAppCloudClient({
          config: verified.config,
          allowlist: env.SUBIZA_SSRF_ALLOWLIST || undefined
        })
        let deduplicated = false
        await updateWhatsappMessageStatuses({
          dbClients,
          workspaceId,
          connectionId: verified.row.id,
          statuses: normalized.statuses
        })
        for (const message of normalized.messages) {
          const result = await ingestInboundWhatsappMessage({
            dbClients,
            realtimeHub,
            storageDriver,
            env,
            workspaceId,
            connectionId: verified.row.id,
            client,
            message,
            logger
          })
          deduplicated = deduplicated || result.deduplicated
        }
        return { ok: true, ...(deduplicated ? { deduplicated } : {}) }
      }
    )

  return new Elysia({ name: 'module:whatsapp' }).use(adminRoutes).use(webhookRoutes)
}
