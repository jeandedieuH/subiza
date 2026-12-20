import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { createAuthPlugin } from '../../plugins/auth'
import { DeveloperModel as M } from './model'
import {
  createWorkspaceApiKey,
  deleteWebhookEndpoint,
  getLiveCardsForConversation,
  listLiveCardEndpoints,
  listWebhookDeliveries,
  listWebhookEndpoints,
  listWorkspaceApiKeys,
  performLiveCardAction,
  replayWebhookDelivery,
  revokeWorkspaceApiKey,
  upsertLiveCardEndpoint,
  upsertWebhookEndpoint
} from './service'

export interface CreateDeveloperModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  jobQueue: JobQueue
  env: AppEnv
}

export function createDeveloperModule({
  dbClients,
  authPlugin,
  keyConfig,
  jobQueue,
  env
}: CreateDeveloperModuleInput) {
  const allowlist = env.SUBIZA_SSRF_ALLOWLIST
  const requireIntegrations = async (workspaceIdRaw: string) => {
    const wsId = safeParsePublicId('workspace', workspaceIdRaw) ?? workspaceIdRaw
    return workspaceHasFeature({ dbClients, workspaceId: wsId, env, feature: 'integrations' })
  }

  return new Elysia({ name: 'module:developer', prefix: '/api/v1/workspaces' })
    .use(authPlugin)
    .get(
      '/:workspaceId/developer/api-keys',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: { 200: M.apiKeysResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, user, status }) => {
        const result = await listWorkspaceApiKeys({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { apiKeys: result.apiKeys }
      }
    )
    .post(
      '/:workspaceId/developer/api-keys',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.createApiKeyBody,
        response: {
          200: M.apiKeyCreateResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          500: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createWorkspaceApiKey({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { apiKey: result.apiKey, plaintextKey: result.plaintextKey }
      }
    )
    .post(
      '/:workspaceId/developer/api-keys/:apiKeyId/revoke',
      { requireAuth: true, params: M.apiKeyParams },
      async ({ params, user, status }) => {
        const result = await revokeWorkspaceApiKey({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          apiKeyId: params.apiKeyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { apiKey: result.apiKey }
      }
    )
    .get(
      '/:workspaceId/developer/webhooks',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: { 200: M.webhooksResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, user, status }) => {
        const result = await listWebhookEndpoints({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { webhooks: result.webhooks }
      }
    )
    .post(
      '/:workspaceId/developer/webhooks',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.upsertWebhookBody,
        response: {
          200: M.webhookResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireIntegrations(params.workspaceId))) {
          return status(403, { error: featureError('integrations') })
        }
        const result = await upsertWebhookEndpoint({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return {
          webhook: result.webhook,
          ...(result.signingSecret ? { signingSecret: result.signingSecret } : {})
        }
      }
    )
    .patch(
      '/:workspaceId/developer/webhooks/:webhookId',
      {
        requireAuth: true,
        params: M.webhookParams,
        body: M.upsertWebhookBody,
        response: {
          200: M.webhookResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireIntegrations(params.workspaceId))) {
          return status(403, { error: featureError('integrations') })
        }
        const result = await upsertWebhookEndpoint({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          webhookId: params.webhookId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return {
          webhook: result.webhook,
          ...(result.signingSecret ? { signingSecret: result.signingSecret } : {})
        }
      }
    )
    .delete(
      '/:workspaceId/developer/webhooks/:webhookId',
      { requireAuth: true, params: M.webhookParams },
      async ({ params, user, status }) => {
        if (!(await requireIntegrations(params.workspaceId))) {
          return status(403, { error: featureError('integrations') })
        }
        const result = await deleteWebhookEndpoint({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          webhookId: params.webhookId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .get(
      '/:workspaceId/developer/webhook-deliveries',
      {
        requireAuth: true,
        params: M.workspaceParams,
        query: z.object({
          status: z.string().optional(),
          endpointId: flexibleIdSchema('webhook').optional()
        }),
        response: { 200: M.deliveriesResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, query, user, status }) => {
        const result = await listWebhookDeliveries({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          statusFilter: query.status,
          endpointId: query.endpointId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { deliveries: result.deliveries }
      }
    )
    .post(
      '/:workspaceId/developer/webhook-deliveries/:deliveryId/replay',
      {
        requireAuth: true,
        params: M.deliveryParams,
        response: {
          200: M.deliveryResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await replayWebhookDelivery({
          dbClients,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          deliveryId: params.deliveryId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { delivery: result.delivery }
      }
    )
    .get(
      '/:workspaceId/live-cards',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: { 200: M.liveCardsResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, user, status }) => {
        const result = await listLiveCardEndpoints({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { endpoints: result.endpoints }
      }
    )
    .post(
      '/:workspaceId/live-cards',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.upsertLiveCardBody,
        response: {
          200: M.liveCardEndpointResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireIntegrations(params.workspaceId))) {
          return status(403, { error: featureError('integrations') })
        }
        const result = await upsertLiveCardEndpoint({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return {
          endpoint: result.endpoint,
          ...(result.signingSecret ? { signingSecret: result.signingSecret } : {})
        }
      }
    )
    .patch(
      '/:workspaceId/live-cards/:liveCardId',
      {
        requireAuth: true,
        params: M.liveCardParams,
        body: M.upsertLiveCardBody,
        response: {
          200: M.liveCardEndpointResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireIntegrations(params.workspaceId))) {
          return status(403, { error: featureError('integrations') })
        }
        const result = await upsertLiveCardEndpoint({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          liveCardId: params.liveCardId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return {
          endpoint: result.endpoint,
          ...(result.signingSecret ? { signingSecret: result.signingSecret } : {})
        }
      }
    )
    .get(
      '/:workspaceId/conversations/:conversationId/live-cards',
      {
        requireAuth: true,
        params: M.conversationParams,
        response: {
          200: M.liveCardsForConversationResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getLiveCardsForConversation({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          conversationId: params.conversationId,
          allowlist
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { cards: result.cards }
      }
    )
    .post(
      '/:workspaceId/live-cards/:liveCardId/conversations/:conversationId/actions',
      {
        requireAuth: true,
        params: z.object({
          workspaceId: M.workspaceParams.shape.workspaceId,
          liveCardId: M.liveCardParams.shape.liveCardId,
          conversationId: M.conversationParams.shape.conversationId
        }),
        body: M.liveCardActionBody,
        response: {
          200: M.liveCardActionResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse,
          422: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await performLiveCardAction({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          liveCardId: params.liveCardId,
          conversationId: params.conversationId,
          action: body.action,
          payload: body.payload,
          allowlist
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true, card: result.card ?? null }
      }
    )
}
