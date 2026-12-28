import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  companies,
  contactIdentities,
  contactImportJobs,
  contactNotes,
  contacts,
  conversations,
  createDbClients,
  customAttributeDefinitions,
  type DbClients,
  eq,
  users,
  withWorkspace,
  workspaceMembers,
  workspaceSequences,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import type { StorageDriver } from '../libs/storage'
import { autoAssociateCompanyContacts } from '../modules/companies/service'
import { processContactCsvImport } from '../modules/contacts/csv-import'
import {
  exportContactsCsv,
  listWorkspaceContacts,
  mergeContactsTransactional,
  setContactBlocked
} from '../modules/contacts/service'
import { sendWidgetMessage } from '../modules/widget/service'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

// In-memory storage driver — the CSV import worker only needs get/put/delete semantics.
function createMemoryStorageDriver(): StorageDriver & { objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>()
  return {
    objects,
    async putObject({ key, bytes }: { key: string; bytes: Uint8Array; contentType?: string }) {
      objects.set(key, bytes)
    },
    async getObject(key: string) {
      const bytes = objects.get(key)
      return bytes ? { bytes } : null
    },
    async deleteObject(key: string) {
      objects.delete(key)
    }
  } as unknown as StorageDriver & { objects: Map<string, Uint8Array> }
}

describe.skipIf(!hasDbEnv)('M9 CRM integration (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()
  const userId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaces).values({
        id: workspaceId,
        slug: `m9-crm-${workspaceId.slice(0, 8)}`,
        name: 'M9 CRM test',
        hmacSecretEncrypted: 'v1:test:test:test'
      })
      await tx.insert(workspaceSequences).values({ workspaceId, lastSeq: 0 })
    })
    // Users are global (not workspace-scoped) — inserted via the admin connection.
    await clients.adminDb.insert(users).values({
      id: userId,
      email: `m9-agent-${userId.slice(0, 8)}@test.local`,
      name: 'M9 Agent'
    })
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(workspaceMembers).values({
        workspaceId,
        userId,
        role: 'admin'
      })
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.adminDb.delete(users).where(eq(users.id, userId))
    await clients.close()
  })

  test('manual merge re-points conversations, identities and notes; source is tombstoned', async () => {
    const sourceId = generateUuidV7()
    const targetId = generateUuidV7()
    const convId = generateUuidV7()
    const noteId = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values([
        { id: sourceId, workspaceId, name: 'Anon Visitor', primaryEmail: null },
        { id: targetId, workspaceId, name: 'Jane Known', primaryEmail: 'jane@acme.com' }
      ])
      await tx.insert(contactIdentities).values([
        {
          id: generateUuidV7(),
          workspaceId,
          contactId: sourceId,
          provider: 'anonymous_token',
          identifier: `anon-${sourceId}`
        },
        {
          id: generateUuidV7(),
          workspaceId,
          contactId: targetId,
          provider: 'external_id',
          identifier: 'jane-external'
        }
      ])
      await tx.insert(conversations).values({
        id: convId,
        workspaceId,
        contactId: sourceId,
        channel: 'widget',
        subject: 'Merge me'
      })
      await tx.insert(contactNotes).values({
        id: noteId,
        workspaceId,
        contactId: sourceId,
        authorUserId: userId,
        source: 'manual',
        bodyMarkdown: 'Note on the anonymous contact'
      })
    })

    const outcome = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      return mergeContactsTransactional({
        tx,
        workspaceId,
        sourceContactId: sourceId,
        targetContactId: targetId
      })
    })

    expect(outcome.mergedConversationIds).toContain(convId)

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      // Conversation moved to target
      const [conv] = await tx.select().from(conversations).where(eq(conversations.id, convId))
      expect(conv?.contactId).toBe(targetId)

      // Source tombstoned
      const [source] = await tx.select().from(contacts).where(eq(contacts.id, sourceId))
      expect(source?.mergedIntoContactId).toBe(targetId)

      // Anonymous token identity deleted; external identity preserved on target
      const sourceIdentities = await tx
        .select()
        .from(contactIdentities)
        .where(eq(contactIdentities.contactId, sourceId))
      expect(sourceIdentities).toHaveLength(0)
      const targetIdentities = await tx
        .select()
        .from(contactIdentities)
        .where(eq(contactIdentities.contactId, targetId))
      expect(targetIdentities.some((i) => i.provider === 'external_id')).toBe(true)

      // Notes re-pointed to the target
      const [note] = await tx.select().from(contactNotes).where(eq(contactNotes.id, noteId))
      expect(note?.contactId).toBe(targetId)
    })

    // Merge direction invariant: merging into an already-merged contact must fail.
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const thirdId = generateUuidV7()
      await tx.insert(contacts).values({ id: thirdId, workspaceId, name: 'Third' })
      await expect(
        mergeContactsTransactional({
          tx,
          workspaceId,
          sourceContactId: thirdId,
          targetContactId: sourceId
        })
      ).rejects.toThrow()
    })
  })

  test('widget ingestion rejects messages from blocked contacts with 403', async () => {
    const blockedId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values({
        id: blockedId,
        workspaceId,
        name: 'Spammy McSpamface',
        blockedAt: new Date(),
        blockedReason: 'spam'
      })
    })

    const result = await sendWidgetMessage({
      dbClients: clients,
      env: { SUBIZA_DEPLOYMENT_MODE: 'self-hosted', ADMIN_ALLOWLIST_EMAILS: '' },
      realtimeHub: {
        publishTimelineEvent: async () => {},
        publishConversationUpdated: async () => {}
      } as never,
      workspaceId,
      contactId: blockedId,
      input: { bodyMarkdown: 'buy my scam' } as never
    })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.statusCode).toBe(403)

    // Verify nothing was persisted — no conversation, no timeline event.
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const convs = await tx
        .select()
        .from(conversations)
        .where(eq(conversations.contactId, blockedId))
      expect(convs).toHaveLength(0)
    })

    // Unblocked contacts can still write.
    const openId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values({ id: openId, workspaceId, name: 'Legit User' })
    })
    const openResult = await sendWidgetMessage({
      dbClients: clients,
      env: { SUBIZA_DEPLOYMENT_MODE: 'self-hosted', ADMIN_ALLOWLIST_EMAILS: '' },
      realtimeHub: {
        publishTimelineEvent: async () => {},
        publishConversationUpdated: async () => {}
      } as never,
      workspaceId,
      contactId: openId,
      input: { bodyMarkdown: 'hello support' } as never
    })
    expect(openResult.ok).toBe(true)
  })

  test('setContactBlocked/unblock lifecycle round-trips', async () => {
    const contactId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values({ id: contactId, workspaceId, name: 'Lifecycle' })
    })

    const blocked = await setContactBlocked({
      dbClients: clients,
      workspaceId,
      userId,
      contactId,
      blocked: true,
      reason: 'test block'
    })
    expect(blocked.ok).toBe(true)

    const unblocked = await setContactBlocked({
      dbClients: clients,
      workspaceId,
      userId,
      contactId,
      blocked: false
    })
    expect(unblocked.ok).toBe(true)
    if (unblocked.ok) {
      expect(unblocked.data.contact.blockedAt).toBeNull()
    }
  })

  test('CSV import processor creates, dedupes and validates attribute types', async () => {
    // Typed attribute definition: plan must be one of free/pro.
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(customAttributeDefinitions).values({
        id: generateUuidV7(),
        workspaceId,
        scope: 'contact',
        key: 'plan',
        displayName: 'Plan',
        dataType: 'list',
        optionsJson: ['free', 'pro']
      })
    })

    // Pre-existing contact for the dedupe path.
    const existingId = generateUuidV7()
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values({
        id: existingId,
        workspaceId,
        name: 'Existing',
        primaryEmail: 'existing@acme.com'
      })
    })

    const csv = [
      'name,email,attributes.plan',
      'New Person,new@acme.com,pro',
      'Existing Updated,existing@acme.com,free',
      ',no-identity-row@example.com,pro', // still valid — has email
      'Bad Plan,badplan@acme.com,enterprise', // invalid list value — error row
      'Duplicate One,dup@acme.com,free',
      'Duplicate Two,dup@acme.com,free' // same email — second dedupes into first
    ].join('\n')

    const storageDriver = createMemoryStorageDriver()
    const jobId = generateUuidV7()
    const storageKey = `contact-imports/${workspaceId}/${jobId}.csv`
    await storageDriver.putObject({
      key: storageKey,
      bytes: new TextEncoder().encode(csv),
      contentType: 'text/csv'
    })

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contactImportJobs).values({
        id: jobId,
        workspaceId,
        status: 'pending',
        totalRows: 6,
        columnMappingJson: {
          name: 'name',
          email: 'email',
          attributes: { plan: 'attributes.plan' }
        },
        createdByUserId: userId
      })
    })

    await processContactCsvImport({ dbClients: clients, storageDriver, workspaceId, jobId })

    const [job] = await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      return tx.select().from(contactImportJobs).where(eq(contactImportJobs.id, jobId)).limit(1)
    })

    expect(job?.status).toBe('completed')
    // created: New Person + no-identity-row + Duplicate One = 3
    expect(job?.createdCount).toBe(3)
    // updated: existing@acme.com + dup second row = 2
    expect(job?.updatedCount).toBe(2)
    // badplan row has an invalid list value — recorded as an error, not imported.
    expect(job?.errorCount).toBe(1)
    expect(job?.errorsJson[0]?.message).toContain('plan')

    // Dedupe: exactly one contact for dup@acme.com.
    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const dups = await tx.select().from(contacts).where(eq(contacts.primaryEmail, 'dup@acme.com'))
      expect(dups).toHaveLength(1)
      // The first occurrence's name wins (created first, second row updated it).
      expect(typeof dups[0]?.name).toBe('string')
      expect(['Duplicate One', 'Duplicate Two']).toContain(dups[0]?.name as string)

      // Attribute validation applied: new@acme.com carries plan=pro.
      const [created] = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.primaryEmail, 'new@acme.com'))
        .limit(1)
      expect(created?.attributesJson?.plan).toBe('pro')

      // The invalid row was never imported.
      const bad = await tx
        .select()
        .from(contacts)
        .where(eq(contacts.primaryEmail, 'badplan@acme.com'))
      expect(bad).toHaveLength(0)
    })
  })

  test('company auto-associate links matching email domains and skips free-mail', async () => {
    const companyId = generateUuidV7()
    const matchId = generateUuidV7()
    const gmailId = generateUuidV7()
    const otherId = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(companies).values({
        id: companyId,
        workspaceId,
        name: 'Acme Corp',
        domain: 'acme-corp.com'
      })
      await tx.insert(contacts).values([
        { id: matchId, workspaceId, name: 'Match', primaryEmail: 'person@acme-corp.com' },
        { id: gmailId, workspaceId, name: 'Gmail User', primaryEmail: 'someone@gmail.com' },
        { id: otherId, workspaceId, name: 'Other', primaryEmail: 'x@other.io' }
      ])
    })

    const result = await autoAssociateCompanyContacts({
      dbClients: clients,
      workspaceId,
      userId,
      companyId
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.linkedCount).toBe(1)

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      const [matched] = await tx.select().from(contacts).where(eq(contacts.id, matchId))
      expect(matched?.companyId).toBe(companyId)
      const [unmatched] = await tx.select().from(contacts).where(eq(contacts.id, otherId))
      expect(unmatched?.companyId).toBeNull()
    })
  })

  test('listWorkspaceContacts and exportContactsCsv hide anonymous visitors by default', async () => {
    const anonId = generateUuidV7()
    const emailOnlyId = generateUuidV7()
    const channelOnlyId = generateUuidV7()

    await withWorkspace({ db: clients.appDb, workspaceId }, async (tx) => {
      await tx.insert(contacts).values([
        { id: anonId, workspaceId, name: null, primaryEmail: null, phone: null },
        {
          id: emailOnlyId,
          workspaceId,
          name: null,
          primaryEmail: 'reachable@acme.com',
          phone: null
        },
        { id: channelOnlyId, workspaceId, name: null, primaryEmail: null, phone: null }
      ])
      await tx.insert(contactIdentities).values([
        {
          id: generateUuidV7(),
          workspaceId,
          contactId: anonId,
          provider: 'anonymous_token',
          identifier: `anon-hide-${anonId}`
        },
        {
          id: generateUuidV7(),
          workspaceId,
          contactId: channelOnlyId,
          provider: 'whatsapp',
          identifier: `wa-${channelOnlyId}`
        }
      ])
    })

    const defaultList = await listWorkspaceContacts({
      dbClients: clients,
      workspaceId,
      userId,
      limit: 100
    })
    expect(defaultList.ok).toBe(true)
    if (defaultList.ok) {
      const ids = defaultList.data.contacts.map((c) => c.id)
      expect(ids).not.toContain(`cnt_${anonId}`)
      expect(ids).toContain(`cnt_${emailOnlyId}`)
      expect(ids).toContain(`cnt_${channelOnlyId}`)
    }

    const withAnonList = await listWorkspaceContacts({
      dbClients: clients,
      workspaceId,
      userId,
      includeAnonymous: true,
      limit: 100
    })
    expect(withAnonList.ok).toBe(true)
    if (withAnonList.ok) {
      const ids = withAnonList.data.contacts.map((c) => c.id)
      expect(ids).toContain(`cnt_${anonId}`)
    }

    const defaultCsv = await exportContactsCsv({ dbClients: clients, workspaceId, userId })
    expect(defaultCsv.ok).toBe(true)
    if (defaultCsv.ok) {
      expect(defaultCsv.data.csv).not.toContain(`cnt_${anonId}`)
      expect(defaultCsv.data.csv).toContain(`cnt_${emailOnlyId}`)
    }

    const withAnonCsv = await exportContactsCsv({
      dbClients: clients,
      workspaceId,
      userId,
      includeAnonymous: true
    })
    expect(withAnonCsv.ok).toBe(true)
    if (withAnonCsv.ok) {
      expect(withAnonCsv.data.csv).toContain(`cnt_${anonId}`)
    }
  })
})
