import {
  and,
  attachments,
  conversations,
  type DbClients,
  eq,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import { generateUuidV7, toPublicId } from '@subiza/shared'
import { type StorageDriver, validateAttachmentUpload } from '../../libs/storage'
import { requireWorkspaceAccess } from '../workspaces/service'
import type { UploadAttachmentDto } from './model'

export type UploadAttachmentResult =
  | { ok: true; data: UploadAttachmentDto }
  | { ok: false; statusCode: 403 | 422; error: string }

export async function uploadWorkspaceAttachment({
  dbClients,
  storageDriver,
  workspaceId,
  uploadedByType,
  uploadedById,
  file,
  maxBytes,
  urlPrefix,
  requireAgentAuth
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  workspaceId: string
  uploadedByType: 'agent' | 'contact'
  uploadedById: string
  file: File
  maxBytes: number
  urlPrefix: string
  requireAgentAuth: boolean
}): Promise<UploadAttachmentResult> {
  if (requireAgentAuth) {
    const access = await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId: uploadedById,
      requiredRole: 'agent'
    })
    if (!access) return { ok: false, statusCode: 403, error: 'Agent role required to upload' }
  }

  if (file.size === 0) {
    return { ok: false, statusCode: 422, error: 'Attachment cannot be empty' }
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      statusCode: 422,
      error: `Attachment exceeds maximum size of ${maxBytes} bytes`
    }
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer())
  let validated: ReturnType<typeof validateAttachmentUpload>
  try {
    validated = validateAttachmentUpload({
      filename: file.name,
      mimeType: file.type,
      bytes: rawBytes,
      maxBytes
    })
  } catch (err) {
    return {
      ok: false,
      statusCode: 422,
      error: err instanceof Error ? err.message : 'Invalid attachment'
    }
  }

  const attachmentId = generateUuidV7()
  const storageKey = `${workspaceId}/${attachmentId}-${validated.safeFilename}`

  await storageDriver.putObject({
    key: storageKey,
    bytes: rawBytes,
    contentType: validated.mimeType
  })

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx.insert(attachments).values({
      id: attachmentId,
      workspaceId,
      storageKey,
      filename: validated.safeFilename,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      uploadedByType,
      uploadedById
    })
  })

  const publicId = toPublicId('attachment', attachmentId)
  return {
    ok: true,
    data: {
      attachment: {
        id: publicId,
        filename: validated.safeFilename,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        url: `${urlPrefix}/${publicId}`
      }
    }
  }
}

export type FetchAttachmentResult =
  | {
      ok: true
      bytes: Uint8Array
      filename: string
      mimeType: string
    }
  | { ok: false; statusCode: 403 | 404; error: string }

export async function fetchStoredAttachment({
  dbClients,
  storageDriver,
  workspaceId,
  attachmentId,
  userId,
  contactId
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  workspaceId: string
  attachmentId: string
  userId?: string | undefined
  contactId?: string | undefined
}): Promise<FetchAttachmentResult> {
  if (userId) {
    const access = await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    })
    if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }
  }

  const record = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(attachments)
      .where(and(eq(attachments.workspaceId, workspaceId), eq(attachments.id, attachmentId)))
      .limit(1)
    if (!row) return null

    if (contactId) {
      const isUploader = row.uploadedByType === 'contact' && row.uploadedById === contactId
      if (!isUploader) {
        if (!row.conversationId) return null
        const [conv] = await tx
          .select({ contactId: conversations.contactId })
          .from(conversations)
          .where(
            and(
              eq(conversations.workspaceId, workspaceId),
              eq(conversations.id, row.conversationId)
            )
          )
          .limit(1)
        if (!conv || conv.contactId !== contactId) return null

        if (row.timelineEventId) {
          const [evt] = await tx
            .select({ visibility: timelineEvents.visibility })
            .from(timelineEvents)
            .where(
              and(
                eq(timelineEvents.workspaceId, workspaceId),
                eq(timelineEvents.id, row.timelineEventId)
              )
            )
            .limit(1)
          if (evt?.visibility !== 'public') return null
        }
      }
    }

    return row
  })

  if (!record) return { ok: false, statusCode: 404, error: 'Attachment not found' }

  const stored = await storageDriver.getObject(record.storageKey)
  if (!stored) return { ok: false, statusCode: 404, error: 'Attachment payload missing' }

  return {
    ok: true,
    bytes: stored.bytes,
    filename: record.filename,
    mimeType: record.mimeType
  }
}
