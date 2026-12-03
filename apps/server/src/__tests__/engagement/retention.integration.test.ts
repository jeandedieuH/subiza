import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  attachments,
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  eq,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import type { StorageDriver } from '../../libs/storage'
import { sweepRetention } from '../../modules/engagement'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('M6 retention sweep (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const contactId = generateUuidV7()
  const oldConversationId = generateUuidV7()
  const newConversationId = generateUuidV7()
  const deletedKeys: string[] = []
  const storageDriver: StorageDriver = {
    async putObject() {},
    async getObject() {
      return null
    },
    async deleteObject(key) {
      deletedKeys.push(key)
    }
  }

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `eng-ret-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M6 retention test',
        hmacSecretEncrypted: 'v1:test:test:test',
        retentionDays: 30
      })
      await tx.insert(contacts).values({ id: contactId, workspaceId })
      await tx.insert(conversations).values([
        {
          id: oldConversationId,
          workspaceId,
          contactId,
          status: 'resolved',
          resolvedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000)
        },
        {
          id: newConversationId,
          workspaceId,
          contactId,
          status: 'resolved',
          resolvedAt: new Date()
        }
      ])
      await tx.insert(timelineEvents).values({
        workspaceId,
        conversationId: oldConversationId,
        seqNum: 1,
        actorType: 'contact',
        eventType: 'message',
        bodyMarkdown: 'expired'
      })
      await tx.insert(attachments).values({
        workspaceId,
        conversationId: oldConversationId,
        storageKey: `${workspaceId}/expired.png`,
        filename: 'expired.png',
        mimeType: 'image/png',
        sizeBytes: 10,
        uploadedByType: 'contact',
        uploadedById: contactId
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('purges expired closed threads, cascade-owned rows, and storage objects only', async () => {
    const result = await sweepRetention({ dbClients: clients, storageDriver })
    expect(result.deletedConversations).toBeGreaterThanOrEqual(1)
    const rows = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => ({
      conversations: await tx
        .select()
        .from(conversations)
        .where(eq(conversations.workspaceId, workspaceId)),
      events: await tx
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.workspaceId, workspaceId)),
      files: await tx.select().from(attachments).where(eq(attachments.workspaceId, workspaceId))
    }))
    expect(rows.conversations.map((row) => row.id)).toEqual([newConversationId])
    expect(rows.events).toHaveLength(0)
    expect(rows.files).toHaveLength(0)
    expect(deletedKeys).toEqual([`${workspaceId}/expired.png`])
  })
})
