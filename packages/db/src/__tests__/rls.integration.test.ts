import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { generateUuidV7 } from '@subiza/shared'
import { eq } from 'drizzle-orm'
import {
  attachments,
  channelConnections,
  contactIdentities,
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  emailThreadRefs,
  runMigrations,
  teams,
  timelineEvents,
  withWorkspace,
  workspaceSequences,
  workspaces
} from '../index'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('PostgreSQL Row-Level Security (subiza_app)', () => {
  let clients: DbClients
  const wsA = generateUuidV7()
  const wsB = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({
      appUrl: appUrl as string,
      adminUrl: adminUrl as string
    })

    await runMigrations({ adminPool: clients.adminPool })

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsA,
        slug: `rls-a-${wsA.slice(0, 8)}`,
        name: 'Workspace A',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        slug: 'team-a',
        name: 'Alpha Team'
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(workspaces).values({
        id: wsB,
        slug: `rls-b-${wsB.slice(0, 8)}`,
        name: 'Workspace B',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(teams).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        slug: 'team-b',
        name: 'Beta Team'
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsA))
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, wsB))
    await clients.close()
  })

  test('returns zero rows when queried without withWorkspace() RLS context', async () => {
    const unscoped = await clients.appDb.select().from(teams)
    expect(unscoped.length).toBe(0)
  })

  test('Workspace A context cannot read or modify Workspace B teams', async () => {
    const visibleToA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx.select().from(teams)
    })

    expect(visibleToA.length).toBe(1)
    expect(visibleToA[0]?.workspaceId).toBe(wsA)
    expect(visibleToA[0]?.slug).toBe('team-a')

    // Attempting to update Workspace B rows while scoped to Workspace A affects 0 rows
    const updated = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      return tx
        .update(teams)
        .set({ name: 'Tampered' })
        .where(eq(teams.workspaceId, wsB))
        .returning({ id: teams.id })
    })
    expect(updated.length).toBe(0)

    // Attempting to insert a row claiming workspaceId = wsB while scoped to wsA fails RLS WITH CHECK
    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(teams).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          slug: 'forged',
          name: 'Forged'
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation across M1 contacts, conversations, timeline_events, attachments, and sequences', async () => {
    const contactA = generateUuidV7()
    const contactB = generateUuidV7()
    const convA = generateUuidV7()
    const convB = generateUuidV7()
    const evtA = generateUuidV7()
    const evtB = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactA, workspaceId: wsA, name: 'Alice A' })
      await tx.insert(contactIdentities).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        contactId: contactA,
        provider: 'anonymous_token',
        identifier: `anon-${contactA}`
      })
      await tx.insert(workspaceSequences).values({ workspaceId: wsA, lastSeq: 1 })
      await tx.insert(conversations).values({
        id: convA,
        workspaceId: wsA,
        contactId: contactA,
        subject: 'A Thread'
      })
      await tx.insert(timelineEvents).values({
        id: evtA,
        workspaceId: wsA,
        conversationId: convA,
        seqNum: 1,
        actorType: 'contact',
        actorId: contactA,
        eventType: 'message',
        bodyMarkdown: 'Secret from A'
      })
      await tx.insert(attachments).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        conversationId: convA,
        timelineEventId: evtA,
        storageKey: `${wsA}/file.png`,
        filename: 'file.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        uploadedByType: 'contact',
        uploadedById: contactA
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(contacts).values({ id: contactB, workspaceId: wsB, name: 'Bob B' })
      await tx.insert(contactIdentities).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        contactId: contactB,
        provider: 'anonymous_token',
        identifier: `anon-${contactB}`
      })
      await tx.insert(workspaceSequences).values({ workspaceId: wsB, lastSeq: 1 })
      await tx.insert(conversations).values({
        id: convB,
        workspaceId: wsB,
        contactId: contactB,
        subject: 'B Thread'
      })
      await tx.insert(timelineEvents).values({
        id: evtB,
        workspaceId: wsB,
        conversationId: convB,
        seqNum: 1,
        actorType: 'contact',
        actorId: contactB,
        eventType: 'message',
        bodyMarkdown: 'Secret from B'
      })
      await tx.insert(attachments).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        conversationId: convB,
        timelineEventId: evtB,
        storageKey: `${wsB}/file.png`,
        filename: 'file.png',
        mimeType: 'image/png',
        sizeBytes: 256,
        uploadedByType: 'contact',
        uploadedById: contactB
      })
    })

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      contacts: await tx.select().from(contacts),
      identities: await tx.select().from(contactIdentities),
      sequences: await tx.select().from(workspaceSequences),
      conversations: await tx.select().from(conversations),
      events: await tx.select().from(timelineEvents),
      attachments: await tx.select().from(attachments)
    }))

    expect(scopedA.contacts.map((c) => c.id)).toEqual([contactA])
    expect(scopedA.identities.every((i) => i.workspaceId === wsA)).toBe(true)
    expect(scopedA.sequences.map((s) => s.workspaceId)).toEqual([wsA])
    expect(scopedA.conversations.map((c) => c.id)).toEqual([convA])
    expect(scopedA.events.map((e) => e.id)).toEqual([evtA])
    expect(scopedA.attachments.every((a) => a.workspaceId === wsA)).toBe(true)

    await expect(
      withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
        await tx.insert(conversations).values({
          id: generateUuidV7(),
          workspaceId: wsB,
          contactId: contactB
        })
      })
    ).rejects.toThrow()
  })

  test('enforces RLS isolation across M2 channel_connections and email_thread_refs', async () => {
    const convA = generateUuidV7()
    const convB = generateUuidV7()
    const contactA = generateUuidV7()
    const contactB = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => {
      await tx.insert(contacts).values({ id: contactA, workspaceId: wsA, name: 'Email A' })
      await tx.insert(conversations).values({
        id: convA,
        workspaceId: wsA,
        contactId: contactA,
        channel: 'email',
        subject: 'Email A'
      })
      await tx.insert(channelConnections).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        provider: 'email_webhook',
        name: 'Resend A',
        configEncrypted: 'v1:test:test:test'
      })
      await tx.insert(emailThreadRefs).values({
        id: generateUuidV7(),
        workspaceId: wsA,
        conversationId: convA,
        messageIdHeader: `<msg-a-${convA}@example.com>`,
        referencesHeaders: []
      })
    })

    await withWorkspace({ db: clients.appDb, workspaceId: wsB }, async (tx) => {
      await tx.insert(contacts).values({ id: contactB, workspaceId: wsB, name: 'Email B' })
      await tx.insert(conversations).values({
        id: convB,
        workspaceId: wsB,
        contactId: contactB,
        channel: 'email',
        subject: 'Email B'
      })
      await tx.insert(channelConnections).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        provider: 'email_webhook',
        name: 'Resend B',
        configEncrypted: 'v1:test:test:test'
      })
      await tx.insert(emailThreadRefs).values({
        id: generateUuidV7(),
        workspaceId: wsB,
        conversationId: convB,
        messageIdHeader: `<msg-b-${convB}@example.com>`,
        referencesHeaders: []
      })
    })

    const scopedA = await withWorkspace({ db: clients.appDb, workspaceId: wsA }, async (tx) => ({
      connections: await tx.select().from(channelConnections),
      refs: await tx.select().from(emailThreadRefs)
    }))

    expect(scopedA.connections.every((c) => c.workspaceId === wsA)).toBe(true)
    expect(scopedA.refs.every((r) => r.workspaceId === wsA)).toBe(true)
  })
})
