import { verifyWidgetToken } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { toPublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { AttachmentModel } from './model'
import { fetchStoredAttachment, uploadWorkspaceAttachment } from './service'

export interface CreateAttachmentsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  storageDriver: StorageDriver
  env: AppEnv
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization')
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1] ?? null
}

function buildDownloadResponse({
  bytes,
  filename,
  mimeType
}: {
  bytes: Uint8Array
  filename: string
  mimeType: string
}): Response {
  const safeName = filename.replace(/"/g, '')
  const bodyBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer
  return new Response(bodyBuffer, {
    status: 200,
    headers: {
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600'
    }
  })
}

export function createAttachmentsModule({
  dbClients,
  authPlugin,
  storageDriver,
  env
}: CreateAttachmentsModuleInput) {
  return new Elysia({ name: 'module:attachments' })
    .use(authPlugin)
    .post(
      '/api/v1/workspaces/:workspaceId/attachments',
      {
        requireAuth: true,
        params: AttachmentModel.workspaceParams,
        body: AttachmentModel.uploadBody,
        response: {
          201: AttachmentModel.uploadResponse,
          401: AttachmentModel.errorResponse,
          403: AttachmentModel.errorResponse,
          422: AttachmentModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const wsPublicId = toPublicId('workspace', params.workspaceId)
        const result = await uploadWorkspaceAttachment({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          uploadedByType: 'agent',
          uploadedById: user.id,
          file: body.file,
          maxBytes: env.UPLOAD_MAX_BYTES,
          urlPrefix: `/api/v1/workspaces/${wsPublicId}/attachments`,
          requireAgentAuth: true
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/attachments/:attachmentId',
      {
        requireAuth: true,
        params: AttachmentModel.attachmentParams
      },
      async ({ params, user, status }) => {
        const result = await fetchStoredAttachment({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          attachmentId: params.attachmentId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return buildDownloadResponse(result)
      }
    )
    .post(
      '/api/v1/widget/attachments',
      {
        body: AttachmentModel.uploadBody,
        response: {
          201: AttachmentModel.uploadResponse,
          401: AttachmentModel.errorResponse,
          403: AttachmentModel.errorResponse,
          422: AttachmentModel.errorResponse
        }
      },
      async ({ request, body, status }) => {
        const token = extractBearerToken(request)
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })

        const result = await uploadWorkspaceAttachment({
          dbClients,
          storageDriver,
          workspaceId: claims.workspaceId,
          uploadedByType: 'contact',
          uploadedById: claims.contactId,
          file: body.file,
          maxBytes: env.UPLOAD_MAX_BYTES,
          urlPrefix: '/api/v1/widget/attachments',
          requireAgentAuth: false
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/api/v1/widget/attachments/:attachmentId',
      {
        params: AttachmentModel.widgetAttachmentParams
      },
      async ({ params, request, query, status }) => {
        const token =
          extractBearerToken(request) ?? (typeof query.token === 'string' ? query.token : null)
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })

        const result = await fetchStoredAttachment({
          dbClients,
          storageDriver,
          workspaceId: claims.workspaceId,
          attachmentId: params.attachmentId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return buildDownloadResponse(result)
      }
    )
}
