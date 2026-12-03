import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  and,
  attachments,
  channelConnections,
  contacts,
  createDbClients,
  type DbClients,
  eq,
  timelineEvents,
  whatsappMessages,
  withWorkspace,
  workspaces
} from '@subiza/db'
import { generateUuidV7, safeParsePublicId } from '@subiza/shared'
import { createInMemoryPubSub } from '../../libs/pubsub'
import { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import { ingestInboundWhatsappMessage } from '../../modules/channels/whatsapp'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

describe.skipIf(!hasDbEnv)('M6 WhatsApp ingestion (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const connectionId = generateUuidV7()
  const storage = new Map<string, Uint8Array>()
  const storageDriver: StorageDriver = {
    async putObject(input) {
      storage.set(input.key, input.bytes)
    },
    async getObject(key) {
      const bytes = storage.get(key)
      return bytes ? { bytes } : null
    },
    async deleteObject(key) {
      storage.delete(key)
    }
  }

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `eng-wa-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M6 WhatsApp test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(channelConnections).values({
        id: connectionId,
        workspaceId,
        provider: 'whatsapp',
        name: 'WhatsApp test',
        configEncrypted: 'v1:test:test:test'
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('ingests media, links the attachment after its timeline event, and deduplicates retries', async () => {
    const pubsub = createInMemoryPubSub()
    const realtimeHub = new RealtimeHub(pubsub)
    const client = {
      downloadMedia: () =>
        Promise.resolve({ bytes: pngBytes, mimeType: 'image/png', filename: 'proof.png' })
    }
    const message = {
      waMessageId: `wam-test-${crypto.randomUUID()}`,
      from: '+1555000999',
      type: 'image',
      media: {
        id: 'media-1',
        mimeType: 'image/png',
        filename: 'proof.png',
        caption: 'proof image'
      },
      timestamp: new Date('2025-01-03T10:00:00Z')
    }

    const first = await ingestInboundWhatsappMessage({
      dbClients: clients,
      realtimeHub,
      storageDriver,
      env: { UPLOAD_MAX_BYTES: 1024 * 1024 } as never,
      workspaceId,
      connectionId,
      client: client as never,
      message
    })
    expect(first.deduplicated).toBe(false)

    const second = await ingestInboundWhatsappMessage({
      dbClients: clients,
      realtimeHub,
      storageDriver,
      env: { UPLOAD_MAX_BYTES: 1024 * 1024 } as never,
      workspaceId,
      connectionId,
      client: client as never,
      message
    })
    expect(second.deduplicated).toBe(true)
    expect(second.conversationId).toBe(first.conversationId)

    const conversationUuid = safeParsePublicId('conversation', first.conversationId ?? '')
    expect(conversationUuid).not.toBeNull()
    const rows = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => ({
      events: await tx
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.conversationId, conversationUuid as string)),
      files: await tx
        .select()
        .from(attachments)
        .where(eq(attachments.conversationId, conversationUuid as string)),
      waRows: await tx
        .select()
        .from(whatsappMessages)
        .where(
          and(
            eq(whatsappMessages.conversationId, conversationUuid as string),
            eq(whatsappMessages.direction, 'inbound')
          )
        ),
      contacts: await tx.select().from(contacts).where(eq(contacts.workspaceId, workspaceId))
    }))
    expect(rows.events).toHaveLength(1)
    expect(rows.files).toHaveLength(1)
    expect(rows.files[0]?.timelineEventId).toBe(rows.events[0]?.id)
    expect(rows.events[0]?.attachmentsJson).toHaveLength(1)
    expect(rows.waRows).toHaveLength(1)
    expect(rows.contacts[0]?.phone).toBe('+1555000999')
    expect(storage.size).toBe(1)
    realtimeHub.close()
  })
})
