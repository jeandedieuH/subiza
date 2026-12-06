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

function isInlineMediaMime(mimeType: string): boolean {
  if (mimeType === 'image/svg+xml') return false
  return mimeType.startsWith('image/') || mimeType.startsWith('audio/') || mimeType === 'video/mp4'
}

function buildDownloadResponse({
  bytes,
  filename,
  mimeType,
  request,
  forceDownload = false
}: {
  bytes: Uint8Array
  filename: string
  mimeType: string
  request?: Request
  forceDownload?: boolean
}): Response {
  const safeName = filename.replace(/"/g, '')
  const disposition = !forceDownload && isInlineMediaMime(mimeType) ? 'inline' : 'attachment'
  const total = bytes.byteLength
  const baseHeaders: Record<string, string> = {
    'Content-Type': mimeType,
    'Content-Disposition': `${disposition}; filename="${safeName}"`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
    'Cache-Control': 'private, max-age=3600'
  }

  const rangeHeader = request?.headers.get('range')
  if (rangeHeader && total > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
    if (match) {
      const startStr = match[1]
      const endStr = match[2]
      let start = startStr ? Number.parseInt(startStr, 10) : 0
      let end = endStr ? Number.parseInt(endStr, 10) : total - 1

      if (!startStr && endStr) {
        const suffixLength = Number.parseInt(endStr, 10)
        start = Math.max(0, total - suffixLength)
        end = total - 1
      }

      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || start > end) {
        return new Response(null, {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` }
        })
      }

      end = Math.min(end, total - 1)
      const chunk = bytes.subarray(start, end + 1)
      const chunkBuffer = chunk.buffer.slice(
        chunk.byteOffset,
        chunk.byteOffset + chunk.byteLength
      ) as ArrayBuffer
      return new Response(chunkBuffer, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(chunk.byteLength)
        }
      })
    }
  }

  const bodyBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer
  return new Response(bodyBuffer, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(total)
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
      async ({ params, request, query, user, status }) => {
        const result = await fetchStoredAttachment({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          attachmentId: params.attachmentId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return buildDownloadResponse({
          ...result,
          request,
          forceDownload: query?.download === '1'
        })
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
          attachmentId: params.attachmentId,
          contactId: claims.contactId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return buildDownloadResponse({
          ...result,
          request,
          forceDownload: query?.download === '1'
        })
      }
    )
}
