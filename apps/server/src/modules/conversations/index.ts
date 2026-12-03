import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { ConversationModel } from './model'
import {
  createAgentTimelineEvent,
  getConversationDetail,
  listConversations,
  updateConversation
} from './service'

export interface CreateConversationsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  realtimeHub: RealtimeHub
  env: AppEnv
  keyConfig?: KeyRingConfig
  storageDriver?: StorageDriver
}

export function createConversationsModule({
  dbClients,
  authPlugin,
  realtimeHub,
  env,
  keyConfig,
  storageDriver
}: CreateConversationsModuleInput) {
  return new Elysia({
    name: 'module:conversations',
    prefix: '/api/v1/workspaces/:workspaceId/conversations'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: ConversationModel.workspaceParams,
        query: ConversationModel.listQuery,
        response: {
          200: ConversationModel.listResponse,
          401: ConversationModel.errorResponse,
          403: ConversationModel.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listConversations({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          query
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .get(
      '/:conversationId',
      {
        requireAuth: true,
        params: ConversationModel.conversationParams,
        response: {
          200: ConversationModel.detailResponse,
          401: ConversationModel.errorResponse,
          403: ConversationModel.errorResponse,
          404: ConversationModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getConversationDetail({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          conversationId: params.conversationId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:conversationId/messages',
      {
        requireAuth: true,
        params: ConversationModel.conversationParams,
        body: ConversationModel.createMessageBody,
        response: {
          201: ConversationModel.createMessageResponse,
          401: ConversationModel.errorResponse,
          403: ConversationModel.errorResponse,
          404: ConversationModel.errorResponse,
          422: ConversationModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createAgentTimelineEvent({
          dbClients,
          realtimeHub,
          env,
          ...(keyConfig ? { keyConfig } : {}),
          ...(storageDriver ? { storageDriver } : {}),
          workspaceId: params.workspaceId,
          conversationId: params.conversationId,
          userId: user.id,
          userName: user.name,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .patch(
      '/:conversationId',
      {
        requireAuth: true,
        params: ConversationModel.conversationParams,
        body: ConversationModel.updateBody,
        response: {
          200: ConversationModel.updateResponse,
          401: ConversationModel.errorResponse,
          403: ConversationModel.errorResponse,
          404: ConversationModel.errorResponse,
          422: ConversationModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateConversation({
          dbClients,
          realtimeHub,
          workspaceId: params.workspaceId,
          conversationId: params.conversationId,
          userId: user.id,
          userName: user.name,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
}
