import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { createAuthPlugin } from '../../plugins/auth'
import { NotificationModel as M } from './model'
import {
  deletePushSubscription,
  getInboxUnreadCounts,
  getNotificationPreferences,
  listAgentNotifications,
  markAllNotificationsRead,
  markConversationRead,
  markNotificationRead,
  registerPushSubscription,
  updateNotificationPreferences
} from './service'

export function createNotificationsModule({
  dbClients,
  authPlugin,
  realtimeHub,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  realtimeHub: import('../../libs/realtime-hub').RealtimeHub
  env: AppEnv
}) {
  return new Elysia({
    name: 'module:notifications',
    prefix: '/api/v1/workspaces/:workspaceId'
  })
    .use(authPlugin)
    .get(
      '/notifications',
      {
        requireAuth: true,
        params: M.workspaceParams,
        query: M.listQuery,
        response: {
          200: M.listResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listAgentNotifications({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          unreadOnly: query.unreadOnly,
          limit: query.limit
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/notifications/:notificationId/read',
      {
        requireAuth: true,
        params: M.notificationParams,
        response: {
          200: M.notificationResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await markNotificationRead({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          notificationId: params.notificationId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { notification: result.notification }
      }
    )
    .post(
      '/notifications/read-all',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: {
          200: M.okResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await markAllNotificationsRead({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
    .get(
      '/notifications/preferences',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: {
          200: M.preferencesResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getNotificationPreferences({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { preferences: result.preferences }
      }
    )
    .put(
      '/notifications/preferences',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.updatePreferencesBody,
        response: {
          200: M.preferencesResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateNotificationPreferences({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { preferences: result.preferences }
      }
    )
    .get(
      '/notifications/vapid-public-key',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: {
          200: M.vapidKeyResponse,
          401: M.errorResponse
        }
      },
      () => ({
        publicKey: env.VAPID_PUBLIC_KEY ?? null
      })
    )
    .post(
      '/notifications/push-subscriptions',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.registerPushBody,
        response: {
          201: M.pushSubscriptionResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          500: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await registerPushSubscription({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, { subscription: result.subscription })
      }
    )
    .delete(
      '/notifications/push-subscriptions/:subscriptionId',
      {
        requireAuth: true,
        params: M.subscriptionParams,
        response: {
          200: M.okResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deletePushSubscription({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          subscriptionId: params.subscriptionId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
    .get(
      '/inbox/unread-counts',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: {
          200: M.unreadCountsResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getInboxUnreadCounts({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/conversations/:conversationId/read',
      {
        requireAuth: true,
        params: M.conversationParams,
        body: M.markConversationReadBody,
        response: {
          200: M.okResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await markConversationRead({
          dbClients,
          realtimeHub,
          workspaceId: params.workspaceId,
          userId: user.id,
          conversationId: params.conversationId,
          lastReadSeq: body.lastReadSeq
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
}
