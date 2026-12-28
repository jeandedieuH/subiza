import { type KeyRingConfig, verifyWidgetToken } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import { buildDownloadResponse } from '../../libs/file-response'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { loadPublicWorkspaceLogo } from '../workspaces/logo'
import { WidgetModel } from './model'
import {
  getWidgetConfig,
  initWidgetSession,
  listWidgetConversationMessages,
  sendWidgetMessage
} from './service'

export interface CreateWidgetModuleInput {
  dbClients: DbClients
  env: AppEnv
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  jobQueue?: JobQueue | null
  storageDriver?: StorageDriver | undefined
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization')
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1] ?? null
}

export function createWidgetModule({
  dbClients,
  env,
  keyConfig,
  realtimeHub,
  jobQueue,
  storageDriver
}: CreateWidgetModuleInput) {
  return new Elysia({ name: 'module:widget', prefix: '/api/v1/widget' })
    .get(
      '/logos/:workspaceId/:filename',
      {
        params: WidgetModel.logoParams
      },
      async ({ params, request, status }) => {
        if (!storageDriver) return status(404, { error: 'Logo not found' })
        const asset = await loadPublicWorkspaceLogo({
          storageDriver,
          workspaceId: params.workspaceId,
          filename: params.filename
        })
        if (!asset) return status(404, { error: 'Logo not found' })
        const response = buildDownloadResponse({
          bytes: asset.bytes,
          filename: asset.filename,
          mimeType: asset.mimeType,
          request,
          cacheControl: 'public, max-age=31536000, immutable'
        })
        // Allow third-party sites embedding the live chat widget to render the icon.
        response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin')
        return response
      }
    )
    .get(
      '/config',
      {
        query: WidgetModel.configQuery,
        response: {
          200: WidgetModel.configResponse,
          403: WidgetModel.errorResponse,
          404: WidgetModel.errorResponse
        }
      },
      async ({ query, status, set }) => {
        const result = await getWidgetConfig({
          dbClients,
          workspaceId: query.workspaceId,
          locale: query.locale
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        // Branding changes infrequently; a short shared cache keeps every page
        // load cheap without making workspace settings edits feel stuck.
        set.headers['cache-control'] = 'public, max-age=60'
        return result.data
      }
    )
    .post(
      '/init',
      {
        body: WidgetModel.initBody,
        response: {
          200: WidgetModel.initResponse,
          401: WidgetModel.errorResponse,
          403: WidgetModel.errorResponse,
          404: WidgetModel.errorResponse,
          422: WidgetModel.errorResponse
        }
      },
      async ({ body, status }) => {
        const result = await initWidgetSession({
          dbClients,
          env,
          keyConfig,
          realtimeHub,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/messages',
      {
        body: WidgetModel.sendMessageBody,
        response: {
          201: WidgetModel.sendMessageResponse,
          401: WidgetModel.errorResponse,
          403: WidgetModel.errorResponse,
          404: WidgetModel.errorResponse,
          422: WidgetModel.errorResponse
        }
      },
      async ({ request, body, status }) => {
        const token = extractBearerToken(request)
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })

        const result = await sendWidgetMessage({
          dbClients,
          realtimeHub,
          jobQueue,
          env,
          workspaceId: claims.workspaceId,
          contactId: claims.contactId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/conversations/:conversationId/messages',
      {
        params: WidgetModel.conversationParams,
        response: {
          200: WidgetModel.messagesResponse,
          401: WidgetModel.errorResponse,
          404: WidgetModel.errorResponse
        }
      },
      async ({ request, params, status }) => {
        const token = extractBearerToken(request)
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })

        const result = await listWidgetConversationMessages({
          dbClients,
          workspaceId: claims.workspaceId,
          contactId: claims.contactId,
          conversationId: params.conversationId
        })
        if (!result) return status(404, { error: 'Conversation not found' })
        return result
      }
    )
}
