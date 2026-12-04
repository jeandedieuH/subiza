import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  contactIdentities,
  contacts,
  conversations,
  createDbClients,
  type DbClients,
  eq,
  externalThreadLinks,
  migrationImports,
  sql,
  timelineEvents,
  workspaces
} from '@subiza/db'
import { generateUuidV7 } from '@subiza/shared'
import { processMigrationImport, queueMigrationImport } from '../modules/importers/service'

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

const keyConfig = {
  currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  previousKeysRaw: ''
}

function intercomExport() {
  return {
    contacts: [{ id: 'ic-contact-1', name: 'Ada', email: 'ada@import.test' }],
    conversations: [
      {
        id: 'ic-conv-1',
        state: 'closed',
        priority: 'high',
        contacts: { data: [{ id: 'ic-contact-1' }] },
        tags: { data: [{ name: 'imported' }] },
        conversation_message: {
          id: 'ic-msg-1',
          body: '<p>first message</p>',
          author: { type: 'contact' },
          created_at: 1_700_000_000
        },
        conversation_parts: {
          data: [
            {
              id: 'ic-msg-2',
              part_type: 'comment',
              body: '<p>agent reply</p>',
              author: { type: 'admin', name: 'Grace' },
              created_at: 1_700_000_100
            }
          ]
        }
      }
    ],
    articles: [
      {
        id: 'ic-art-1',
        title: 'Imported Article',
        state: 'published',
        body: '<p>article body</p>',
        collection: { title: 'Imported Guides', slug: 'imported-guides' }
      }
    ]
  }
}

describe.skipIf(!hasDbEnv)('M7 migration importers (PostgreSQL)', () => {
  let clients: DbClients
  const workspaceId = generateUuidV7()

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await clients.adminDb.insert(workspaces).values({
      id: workspaceId,
      slug: `m7-import-${crypto.randomUUID().slice(0, 8)}`,
      name: 'M7 importer test',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.close()
  })

  test('imports an Intercom export end-to-end and is fully idempotent on re-run', async () => {
    const queued = await queueMigrationImport({
      dbClients: clients,
      keyConfig,
      jobQueue: null,
      workspaceId,
      input: { provider: 'intercom', sourceType: 'json', payload: intercomExport() }
    })
    expect(queued.status).toBe('queued')
    expect(queued.id.startsWith('mig_')).toBe(true)

    // The raw uuid is easier to recover from the row itself than by un-prefixing the public id.
    const [row] = await clients.adminDb
      .select()
      .from(migrationImports)
      .where(eq(migrationImports.workspaceId, workspaceId))
      .limit(1)
    if (!row) throw new Error('import row was not persisted')

    for (let run = 0; run < 2; run += 1) {
      await processMigrationImport({
        dbClients: clients,
        keyConfig,
        jobQueue: null,
        workspaceId,
        importId: row.id
      })
    }

    // Exactly one contact with both provider + email identities.
    const contactRows = await clients.adminDb
      .select()
      .from(contacts)
      .where(eq(contacts.workspaceId, workspaceId))
    expect(contactRows).toHaveLength(1)
    expect(contactRows[0]?.primaryEmail).toBe('ada@import.test')
    const identities = await clients.adminDb
      .select()
      .from(contactIdentities)
      .where(eq(contactIdentities.workspaceId, workspaceId))
    expect(identities).toHaveLength(2)

    // Exactly one conversation mapped through external_thread_links.
    const conversationRows = await clients.adminDb
      .select()
      .from(conversations)
      .where(eq(conversations.workspaceId, workspaceId))
    expect(conversationRows).toHaveLength(1)
    expect(conversationRows[0]?.status).toBe('resolved')
    expect(conversationRows[0]?.tagsText).toEqual(['imported'])
    const links = await clients.adminDb
      .select()
      .from(externalThreadLinks)
      .where(eq(externalThreadLinks.workspaceId, workspaceId))
    expect(links).toHaveLength(1)
    expect(links[0]?.externalId).toBe('ic-conv-1')

    // Exactly two messages after TWO runs — external message IDs dedupe retries.
    const events = await clients.adminDb
      .select()
      .from(timelineEvents)
      .where(eq(timelineEvents.workspaceId, workspaceId))
    expect(events).toHaveLength(2)
    expect(events.some((event) => event.actorType === 'agent')).toBe(true)

    // One published KB article; no duplicates on re-import.
    const articleCount = await clients.adminDb.execute(sql`
      select count(*)::int as count from kb_articles where workspace_id = ${workspaceId}
    `)
    expect((articleCount.rows[0] as { count: number }).count).toBe(1)

    // Import row records completion + accurate cumulative stats.
    const [finalRow] = await clients.adminDb
      .select()
      .from(migrationImports)
      .where(eq(migrationImports.workspaceId, workspaceId))
    expect(finalRow?.status).toBe('completed')
    expect(finalRow?.statsJson.messages).toBe(2)
    expect(finalRow?.statsJson.kbArticles).toBe(1)
  })
})
