import { type DbClients, eq, kbMediaAssets, withWorkspace } from '@subiza/db'
import { generateUuidV7, type KbMediaAssetDto, toPublicId } from '@subiza/shared'
import { type StorageDriver, validateAttachmentUpload } from '../../libs/storage'
import { requireWorkspaceAccess } from '../workspaces/service'

export const KB_MEDIA_MAX_BYTES = 40 * 1024 * 1024
const KB_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'video/mp4'
])

function toMediaDto(row: typeof kbMediaAssets.$inferSelect): KbMediaAssetDto {
  const publicId = toPublicId('kbMedia', row.id)
  return {
    id: publicId,
    workspaceId: row.workspaceId,
    portalId: row.portalId,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    altText: row.altText,
    url: `/api/v1/public/kb-media/${publicId}`,
    createdAt: row.createdAt.toISOString()
  }
}

/** Stores Help Center media separately from private conversation attachments so articles can embed stable public URLs. */
export async function uploadKbMediaAsset({
  dbClients,
  storageDriver,
  workspaceId,
  userId,
  portalId,
  altText,
  file
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  workspaceId: string
  userId: string
  portalId?: string | undefined
  altText?: string | undefined
  file: File
}): Promise<
  | { ok: true; data: { media: KbMediaAssetDto } }
  | { ok: false; statusCode: 403 | 422; error: string }
> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Agent role required to upload media' }
  if (file.size === 0) return { ok: false, statusCode: 422, error: 'Media file cannot be empty' }
  if (file.size > KB_MEDIA_MAX_BYTES) {
    return { ok: false, statusCode: 422, error: 'Media file exceeds the 40 MB limit' }
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  let validated: ReturnType<typeof validateAttachmentUpload>
  try {
    validated = validateAttachmentUpload({
      filename: file.name,
      mimeType: file.type,
      bytes,
      maxBytes: KB_MEDIA_MAX_BYTES
    })
  } catch (error) {
    return {
      ok: false,
      statusCode: 422,
      error: error instanceof Error ? error.message : 'Invalid media file'
    }
  }
  if (!KB_MEDIA_MIME_TYPES.has(validated.mimeType)) {
    return {
      ok: false,
      statusCode: 422,
      error: 'Help Center media supports PNG, JPEG, GIF, WebP, and MP4 files'
    }
  }

  const mediaId = generateUuidV7()
  const storageKey = `kb-media/${workspaceId}/${mediaId}-${validated.safeFilename}`
  await storageDriver.putObject({ key: storageKey, bytes, contentType: validated.mimeType })

  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .insert(kbMediaAssets)
      .values({
        id: mediaId,
        workspaceId,
        portalId: portalId ?? null,
        storageKey,
        filename: validated.safeFilename,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        altText: altText?.trim() || null,
        uploadedByUserId: userId
      })
      .returning()
  )
  if (!row) return { ok: false, statusCode: 422, error: 'Failed to store media metadata' }
  return { ok: true, data: { media: toMediaDto(row) } }
}

/** Public reads deliberately use adminDb + UUIDv7 capability URLs instead of tenant RLS context. */
export async function fetchPublicKbMediaAsset({
  dbClients,
  storageDriver,
  mediaId
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  mediaId: string
}): Promise<
  | {
      ok: true
      data: {
        bytes: Uint8Array
        filename: string
        mimeType: string
        sizeBytes: number
        workspaceId: string
        portalId: string | null
      }
    }
  | { ok: false; statusCode: 404; error: string }
> {
  const [row] = await dbClients.adminDb
    .select()
    .from(kbMediaAssets)
    .where(eq(kbMediaAssets.id, mediaId))
    .limit(1)
  if (!row) return { ok: false, statusCode: 404, error: 'Media not found' }

  const object = await storageDriver.getObject(row.storageKey)
  if (!object) return { ok: false, statusCode: 404, error: 'Media object not found' }
  return {
    ok: true,
    data: {
      bytes: object.bytes,
      filename: row.filename,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      workspaceId: row.workspaceId,
      portalId: row.portalId
    }
  }
}
