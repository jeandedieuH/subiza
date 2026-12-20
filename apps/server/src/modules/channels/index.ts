import type { KeyRingConfig } from '@subiza/auth'
import { verifyAndParseInboundWebhook } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { ChannelModel } from './model'
import {
  createEmailConnection,
  deleteEmailConnection,
  findWebhookConnectionSecrets,
  ingestInboundEmail,
  listEmailConnections,
  previewEmailReply,
  testEmailConnection
} from './service'

export interface CreateChannelsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  storageDriver: StorageDriver
  env: AppEnv
  logger: AppLogger
}

async function parseWebhookPayload(
  request: Request
): Promise<{ rawBody: string; parsedBody: unknown }> {
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData()
    const record: Record<string, unknown> = {}
    form.forEach((value, key) => {
      if (typeof value === 'string') {
        record[key] = value
      }
    })
    return { rawBody: JSON.stringify(record), parsedBody: record }
  }

  const rawBody = await request.text()
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(rawBody)
    const record: Record<string, unknown> = {}
    params.forEach((value, key) => {
      record[key] = value
    })
    return { rawBody, parsedBody: record }
  }

  try {
    const parsedBody = rawBody ? (JSON.parse(rawBody) as unknown) : {}
    return { rawBody, parsedBody }
  } catch {
    return { rawBody, parsedBody: null }
  }
}

export function createChannelsModule({
  dbClients,
  authPlugin,
  keyConfig,
  realtimeHub,
  storageDriver,
  env,
  logger
}: CreateChannelsModuleInput) {
  const workspaceRoutes = new Elysia({
    name: 'module:channels:workspace',
    prefix: '/api/v1/workspaces/:workspaceId/channels/email'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: ChannelModel.workspaceParams,
        response: {
          200: ChannelModel.listResponse,
          401: ChannelModel.errorResponse,
          403: ChannelModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listEmailConnections({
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
        params: ChannelModel.workspaceParams,
        body: ChannelModel.createBody,
        response: {
          201: ChannelModel.createResponse,
          401: ChannelModel.errorResponse,
          403: ChannelModel.errorResponse,
          422: ChannelModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createEmailConnection({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .delete(
      '/:connectionId',
      {
        requireAuth: true,
        params: ChannelModel.connectionParams,
        response: {
          200: ChannelModel.deleteResponse,
          401: ChannelModel.errorResponse,
          403: ChannelModel.errorResponse,
          404: ChannelModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteEmailConnection({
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
      '/:connectionId/test',
      {
        requireAuth: true,
        params: ChannelModel.connectionParams,
        response: {
          200: ChannelModel.testResponse,
          401: ChannelModel.errorResponse,
          403: ChannelModel.errorResponse,
          404: ChannelModel.errorResponse,
          422: ChannelModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await testEmailConnection({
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
    .post(
      '/preview',
      {
        requireAuth: true,
        params: ChannelModel.workspaceParams,
        body: ChannelModel.previewBody,
        response: {
          200: ChannelModel.previewResponse,
          401: ChannelModel.errorResponse,
          403: ChannelModel.errorResponse,
          422: ChannelModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await previewEmailReply({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          userName: user.name,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )

  const webhookRoutes = new Elysia({
    name: 'module:channels:webhooks',
    prefix: '/api/v1/webhooks/email'
  }).post(
    '/:provider/:workspaceId',
    {
      parse: 'none',
      params: ChannelModel.webhookParams,
      response: {
        200: ChannelModel.webhookAckResponse,
        400: ChannelModel.errorResponse,
        401: ChannelModel.errorResponse,
        404: ChannelModel.errorResponse
      }
    },
    async ({ params, request, status }) => {
      const configs = await findWebhookConnectionSecrets({
        dbClients,
        keyConfig,
        workspaceId: params.workspaceId,
        provider: params.provider
      })

      if (configs.length === 0) {
        return status(404, { error: 'No active email webhook connection for provider' })
      }

      const { rawBody, parsedBody } = await parseWebhookPayload(request)
      const headerRecord: Record<string, string | undefined> = {}
      request.headers.forEach((value, key) => {
        headerRecord[key] = value
      })

      let verifiedEmail: Awaited<ReturnType<typeof verifyAndParseInboundWebhook>> | null = null
      for (const cfg of configs) {
        const attempt = await verifyAndParseInboundWebhook({
          provider: params.provider,
          headers: headerRecord,
          rawBody,
          parsedBody,
          webhookSecret: cfg.webhookSecret
        })
        if (attempt.ok) {
          verifiedEmail = attempt
          break
        }
        verifiedEmail = attempt
      }

      if (!verifiedEmail?.ok) {
        return status(verifiedEmail?.statusCode ?? 401, {
          error: verifiedEmail?.error ?? 'Webhook signature verification failed'
        })
      }

      const ingested = await ingestInboundEmail({
        dbClients,
        keyConfig,
        realtimeHub,
        storageDriver,
        env,
        workspaceId: params.workspaceId,
        email: verifiedEmail.email,
        logger
      })

      return {
        ok: true,
        ...(ingested.deduplicated ? { deduplicated: true } : {}),
        ...(ingested.suppressed ? { suppressed: true } : {}),
        ...(ingested.conversationId ? { conversationId: ingested.conversationId } : {})
      }
    }
  )

  return new Elysia({ name: 'module:channels' }).use(workspaceRoutes).use(webhookRoutes)
}
