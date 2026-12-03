import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  analyticsDailyMetrics,
  contactIdentities,
  contacts,
  conversations,
  createDbClients,
  csatRatings,
  type DbClients,
  eq,
  mobileDevices,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { cryptographicallyEraseContact } from '../../modules/engagement'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('M6 GDPR cryptographic erasure (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const contactId = generateUuidV7()
  const conversationId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `eng-gdpr-${crypto.randomUUID().slice(0, 8)}`,
        name: 'M6 GDPR test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(contacts).values({
        id: contactId,
        workspaceId,
        name: 'Jane Privacy',
        primaryEmail: 'jane.privacy@example.com',
        phone: '+1555000111',
        attributesJson: { vip: true, notes: 'sensitive note' }
      })
      await tx.insert(contactIdentities).values({
        workspaceId,
        contactId,
        provider: 'whatsapp',
        identifier: '+1555000111'
      })
      await tx.insert(mobileDevices).values({
        workspaceId,
        contactId,
        platform: 'ios',
        pushToken: `ExponentPushToken[${crypto.randomUUID()}]`
      })
      await tx.insert(conversations).values({
        id: conversationId,
        workspaceId,
        contactId,
        channel: 'whatsapp',
        subject: 'Jane Privacy billing question',
        status: 'resolved',
        lastEventPreview: 'My card number is sensitive',
        resolvedAt: new Date('2025-01-02T12:00:00Z')
      })
      await tx.insert(timelineEvents).values({
        workspaceId,
        conversationId,
        seqNum: 1,
        actorType: 'contact',
        actorId: contactId,
        actorName: 'Jane Privacy',
        eventType: 'message',
        bodyMarkdown: 'My card number is sensitive',
        bodyHtmlSanitized: '<p>My card number is sensitive</p>',
        channelMetaJson: { email: 'jane.privacy@example.com' }
      })
      await tx.insert(csatRatings).values({
        workspaceId,
        conversationId,
        contactId,
        score: 5,
        comment: 'Jane loved the support',
        channel: 'whatsapp'
      })
      await tx.insert(analyticsDailyMetrics).values({
        workspaceId,
        bucketDay: new Date('2025-01-02T00:00:00Z'),
        channel: 'whatsapp',
        conversationsOpened: 1,
        conversationsResolved: 1,
        csatSum: 5,
        csatCount: 1
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('removes contact PII while preserving aggregate rollup totals', async () => {
    const result = await cryptographicallyEraseContact({
      dbClients: clients,
      workspaceId,
      contactId
    })
    expect(result.erasedConversations).toBe(1)
    expect(result.pseudonym).toMatch(/^[0-9a-f]{24}$/)

    const verification = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const [contact] = await tx.select().from(contacts).where(eq(contacts.id, contactId))
      const identities = await tx
        .select()
        .from(contactIdentities)
        .where(eq(contactIdentities.contactId, contactId))
      const devices = await tx
        .select()
        .from(mobileDevices)
        .where(eq(mobileDevices.contactId, contactId))
      const events = await tx
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.conversationId, conversationId))
      const [rating] = await tx
        .select()
        .from(csatRatings)
        .where(eq(csatRatings.contactId, contactId))
      const [rollup] = await tx
        .select()
        .from(analyticsDailyMetrics)
        .where(eq(analyticsDailyMetrics.workspaceId, workspaceId))
      return { contact, identities, devices, events, rating, rollup }
    })

    expect(verification.contact?.primaryEmail).toBeNull()
    expect(verification.contact?.phone).toBeNull()
    expect(verification.contact?.name).not.toContain('Jane')
    expect(verification.contact?.attributesJson).toMatchObject({ gdprErased: true })
    expect(verification.contact?.anonymizedAt).toBeInstanceOf(Date)
    expect(verification.identities).toHaveLength(0)
    expect(verification.devices).toHaveLength(0)
    expect(verification.events.every((event) => event.bodyMarkdown === '[erased]')).toBe(true)
    expect(verification.events.every((event) => event.actorName === null)).toBe(true)
    expect(
      verification.events.every((event) => JSON.stringify(event.channelMetaJson) === '{}')
    ).toBe(true)
    expect(verification.rating?.comment).toBeNull()

    // Aggregate rows intentionally contain no contact identifiers, so historical metrics survive erasure unchanged.
    expect(verification.rollup).toMatchObject({
      conversationsOpened: 1,
      conversationsResolved: 1,
      csatSum: 5,
      csatCount: 1,
      channel: 'whatsapp'
    })
  })
})
