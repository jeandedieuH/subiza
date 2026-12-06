import { createHash } from 'node:crypto'
import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  and,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  type DbTransaction,
  eq,
  externalThreadLinks,
  kbArticles,
  kbCollections,
  kbSources,
  migrationImports,
  sql,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import {
  type CreateMigrationImportInput,
  generateUuidV7,
  type MigrationApiConfig,
  type MigrationImportDto,
  type MigrationImportStats,
  type MigrationProvider,
  toPublicId
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { invalidateHelpCenterCache } from '../help-center/service'
import { knowledgeJobNames } from '../knowledge/service'
import { fetchMigrationApiPayload } from './api'
import { migrationJobNames } from './jobs'
import { normalizeChatwootPayload, normalizeIntercomPayload } from './normalize'
import type { CanonicalMigrationPayload, ImportedContact, ImportedConversation } from './types'

function emptyStats(): MigrationImportStats {
  return { contacts: 0, conversations: 0, messages: 0, kbArticles: 0, skipped: 0 }
}

function mapImport(row: typeof migrationImports.$inferSelect): MigrationImportDto {
  return {
    id: toPublicId('migrationImport', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: row.provider as MigrationProvider,
    sourceType: row.sourceType as 'json' | 'api',
    status: row.status as MigrationImportDto['status'],
    stats: { ...emptyStats(), ...row.statsJson },
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null
  }
}

function encryptConfig({
  keyConfig,
  workspaceId,
  input
}: {
  keyConfig: KeyRingConfig
  workspaceId: string
  input: CreateMigrationImportInput
}) {
  return encryptSecret({
    plaintext: JSON.stringify({
      sourceType: input.sourceType,
      payload: input.payload,
      api: input.api
    }),
    workspaceId,
    keyConfig
  })
}

async function updateImportRow({
  dbClients,
  workspaceId,
  importId,
  patch
}: {
  dbClients: DbClients
  workspaceId: string
  importId: string
  patch: Partial<{
    status: 'queued' | 'running' | 'completed' | 'failed'
    configEncrypted: string
    statsJson: MigrationImportStats
    error: string | null
    startedAt: Date | null
    completedAt: Date | null
  }>
}) {
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(migrationImports)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(migrationImports.workspaceId, workspaceId), eq(migrationImports.id, importId)))
  })
}

export async function queueMigrationImport({
  dbClients,
  keyConfig,
  jobQueue,
  workspaceId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue | null
  workspaceId: string
  input: CreateMigrationImportInput
}) {
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(migrationImports)
      .values({
        workspaceId,
        provider: input.provider,
        sourceType: input.sourceType,
        status: 'queued',
        configEncrypted: encryptConfig({ keyConfig, workspaceId, input }),
        statsJson: emptyStats()
      })
      .returning()
    return created
  })
  if (!row) throw new Error('Unable to create migration import')
  await jobQueue?.send(
    migrationJobNames.processImport,
    { workspaceId, importId: row.id },
    { singletonKey: `migration-import:${row.id}` }
  )
  return mapImport(row)
}

export async function listMigrationImports({
  dbClients,
  workspaceId
}: {
  dbClients: DbClients
  workspaceId: string
}) {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(migrationImports)
      .where(eq(migrationImports.workspaceId, workspaceId))
      .orderBy(sql`${migrationImports.createdAt} DESC`)
      .limit(100)
  )
  return rows.map(mapImport)
}

export async function getMigrationImport({
  dbClients,
  workspaceId,
  importId
}: {
  dbClients: DbClients
  workspaceId: string
  importId: string
}) {
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(migrationImports)
      .where(and(eq(migrationImports.workspaceId, workspaceId), eq(migrationImports.id, importId)))
      .limit(1)
    return found
  })
  return row ? mapImport(row) : null
}

async function upsertContact({
  tx,
  workspaceId,
  provider,
  input
}: {
  tx: DbTransaction
  workspaceId: string
  provider: MigrationProvider
  input: ImportedContact
}): Promise<string> {
  const identifier = input.externalId
  const [identity] = await tx
    .select()
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.workspaceId, workspaceId),
        eq(contactIdentities.provider, provider),
        eq(contactIdentities.identifier, identifier)
      )
    )
    .limit(1)

  let contactId = identity?.contactId
  if (!contactId && input.email) {
    const [emailIdentity] = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.provider, 'email'),
          eq(contactIdentities.identifier, input.email.toLowerCase())
        )
      )
      .limit(1)
    contactId = emailIdentity?.contactId
  }

  const now = new Date()
  if (!contactId) {
    const [created] = await tx
      .insert(contacts)
      .values({
        workspaceId,
        name: input.name ?? null,
        primaryEmail: input.email?.toLowerCase() ?? null,
        phone: input.phone ?? null,
        locale: input.locale ?? 'en',
        timezone: input.timezone ?? null,
        attributesJson: { ...(input.attributes ?? {}), importedFrom: provider },
        firstSeenAt: now,
        lastSeenAt: now
      })
      .returning({ id: contacts.id })
    if (!created) throw new Error(`Unable to create imported contact ${identifier}`)
    contactId = created.id
  } else {
    const [existing] = await tx.select().from(contacts).where(eq(contacts.id, contactId)).limit(1)
    await tx
      .update(contacts)
      .set({
        name: existing?.name ?? input.name ?? null,
        primaryEmail: existing?.primaryEmail ?? input.email?.toLowerCase() ?? null,
        phone: existing?.phone ?? input.phone ?? null,
        locale: existing?.locale ?? input.locale ?? 'en',
        timezone: existing?.timezone ?? input.timezone ?? null,
        attributesJson: {
          ...(existing?.attributesJson ?? {}),
          ...(input.attributes ?? {}),
          importedFrom: provider
        },
        updatedAt: now
      })
      .where(eq(contacts.id, contactId))
  }

  await tx
    .insert(contactIdentities)
    .values({
      workspaceId,
      contactId,
      provider,
      identifier,
      verifiedAt: now,
      metaJson: { migrationImport: true }
    })
    .onConflictDoNothing()
  if (input.email) {
    await tx
      .insert(contactIdentities)
      .values({
        workspaceId,
        contactId,
        provider: 'email',
        identifier: input.email.toLowerCase(),
        verifiedAt: now,
        metaJson: { migrationImport: true }
      })
      .onConflictDoNothing()
  }
  return contactId
}

async function importConversation({
  tx,
  workspaceId,
  provider,
  input,
  contactId,
  stats
}: {
  tx: DbTransaction
  workspaceId: string
  provider: MigrationProvider
  input: ImportedConversation
  contactId: string
  stats: MigrationImportStats
}) {
  const [link] = await tx
    .select()
    .from(externalThreadLinks)
    .where(
      and(
        eq(externalThreadLinks.workspaceId, workspaceId),
        eq(externalThreadLinks.provider, provider),
        eq(externalThreadLinks.externalId, input.externalId)
      )
    )
    .limit(1)

  const now = new Date()
  let conversationId = link?.conversationId
  if (!conversationId) {
    const [created] = await tx
      .insert(conversations)
      .values({
        workspaceId,
        contactId,
        channel: 'api',
        status: input.status,
        priority: input.priority,
        subject: input.subject ?? null,
        tagsText: input.tags,
        resolvedAt: input.resolvedAt ?? null,
        metadataJson: {
          importedFrom: provider,
          externalId: input.externalId,
          externalUrl: input.externalUrl ?? null
        },
        createdAt: input.createdAt ?? now,
        updatedAt: now
      })
      .returning({ id: conversations.id })
    if (!created) throw new Error(`Unable to create imported conversation ${input.externalId}`)
    conversationId = created.id
    await tx
      .insert(externalThreadLinks)
      .values({
        workspaceId,
        conversationId,
        provider,
        externalId: input.externalId,
        externalUrl: input.externalUrl ?? null,
        status: input.status,
        metaJson: { migrationImport: true }
      })
      .onConflictDoNothing()
    stats.conversations += 1
  } else {
    await tx
      .update(conversations)
      .set({
        status: input.status,
        priority: input.priority,
        subject: input.subject ?? null,
        tagsText: input.tags,
        resolvedAt: input.resolvedAt ?? null,
        updatedAt: now
      })
      .where(eq(conversations.id, conversationId))
    stats.skipped += 1
  }

  const existingEvents = await tx
    .select({
      id: timelineEvents.id,
      seqNum: timelineEvents.seqNum,
      channelMetaJson: timelineEvents.channelMetaJson,
      createdAt: timelineEvents.createdAt
    })
    .from(timelineEvents)
    .where(
      and(
        eq(timelineEvents.workspaceId, workspaceId),
        eq(timelineEvents.conversationId, conversationId)
      )
    )
  const existingMessageIds = new Set(
    existingEvents
      .map((event) => event.channelMetaJson.externalMessageId)
      .filter((value): value is string => typeof value === 'string')
  )

  let latest: { id: string; at: Date; preview: string } | null = null
  for (const message of input.messages) {
    if (existingMessageIds.has(message.externalId)) {
      stats.skipped += 1
      continue
    }
    // Workspace sequence numbers must be monotonic across the whole tenant;
    // use the same allocator as live traffic so imported and realtime events interleave safely.
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: message.authorType,
        actorId: null,
        actorName:
          message.authorName ??
          (message.authorType === 'contact' ? 'Imported customer' : 'Imported agent'),
        eventType: message.visibility === 'internal' ? 'internal_note' : 'message',
        visibility: message.visibility,
        bodyMarkdown: message.body,
        channelMetaJson: {
          importedFrom: provider,
          externalMessageId: message.externalId
        },
        createdAt: message.createdAt
      })
      .returning({ id: timelineEvents.id })
    if (!event) continue
    stats.messages += 1
    if (!latest || message.createdAt >= latest.at) {
      latest = { id: event.id, at: message.createdAt, preview: message.body.slice(0, 180) }
    }
  }

  if (latest) {
    await tx
      .update(conversations)
      .set({
        lastEventId: latest.id,
        lastEventAt: latest.at,
        lastEventPreview: latest.preview,
        firstRespondedAt: input.messages.some((message) => message.authorType === 'agent')
          ? (input.messages.find((message) => message.authorType === 'agent')?.createdAt ?? null)
          : null,
        updatedAt: now
      })
      .where(eq(conversations.id, conversationId))
  }
}

async function upsertKbArticles({
  dbClients,
  keyConfig,
  jobQueue,
  workspaceId,
  provider,
  payload,
  stats
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue | null
  workspaceId: string
  provider: MigrationProvider
  payload: CanonicalMigrationPayload
  stats: MigrationImportStats
}) {
  if (!payload.kbArticles.length) return
  const changedArticleIds: string[] = []
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    let [source] = await tx
      .select()
      .from(kbSources)
      .where(and(eq(kbSources.workspaceId, workspaceId), eq(kbSources.type, 'migration_import')))
      .limit(1)
    if (!source) {
      const [created] = await tx
        .insert(kbSources)
        .values({
          workspaceId,
          type: 'migration_import',
          name: `${provider === 'intercom' ? 'Intercom' : 'Chatwoot'} migration`,
          configEncrypted: encryptSecret({
            plaintext: JSON.stringify({ type: 'migration_import', provider }),
            workspaceId,
            keyConfig
          }),
          syncStatus: 'ready',
          lastSyncedAt: now
        })
        .returning()
      source = created
    }
    if (!source) throw new Error('Unable to create migration knowledge source')

    const collectionIds = new Map<string, string>()
    for (const article of payload.kbArticles) {
      let collectionId = collectionIds.get(article.collectionSlug)
      if (!collectionId) {
        const [existingCollection] = await tx
          .select()
          .from(kbCollections)
          .where(
            and(
              eq(kbCollections.workspaceId, workspaceId),
              eq(kbCollections.slug, article.collectionSlug)
            )
          )
          .limit(1)
        if (existingCollection) {
          collectionId = existingCollection.id
        } else {
          const [createdCollection] = await tx
            .insert(kbCollections)
            .values({
              workspaceId,
              slug: article.collectionSlug,
              title: article.collectionTitle,
              visibility: 'public',
              locale: article.locale
            })
            .returning({ id: kbCollections.id })
          if (!createdCollection) throw new Error('Unable to create imported collection')
          collectionId = createdCollection.id
        }
        collectionIds.set(article.collectionSlug, collectionId)
      }

      const hash = createHash('sha256').update(article.contentMarkdown).digest('hex')
      const [existing] = await tx
        .select()
        .from(kbArticles)
        .where(
          and(
            eq(kbArticles.workspaceId, workspaceId),
            eq(kbArticles.collectionId, collectionId),
            eq(kbArticles.slug, article.slug)
          )
        )
        .limit(1)
      if (existing?.contentHash === hash) {
        stats.skipped += 1
        continue
      }
      let articleId = existing?.id
      if (articleId) {
        await tx
          .update(kbArticles)
          .set({
            title: article.title,
            contentMarkdown: article.contentMarkdown,
            contentHash: hash,
            compiledHtmlCache: null,
            status: article.status,
            locale: article.locale,
            sourceId: source.id,
            sourceUrl: article.sourceUrl ?? null,
            updatedAt: now
          })
          .where(eq(kbArticles.id, articleId))
      } else {
        const [created] = await tx
          .insert(kbArticles)
          .values({
            workspaceId,
            collectionId,
            sourceId: source.id,
            slug: article.slug,
            title: article.title,
            contentMarkdown: article.contentMarkdown,
            contentHash: hash,
            status: article.status,
            locale: article.locale,
            sourceUrl: article.sourceUrl ?? null,
            publishedAt: article.status === 'published' ? now : null
          })
          .returning({ id: kbArticles.id })
        articleId = created?.id
      }
      if (articleId) {
        changedArticleIds.push(articleId)
        stats.kbArticles += 1
      }
    }
  })

  if (changedArticleIds.length) invalidateHelpCenterCache(workspaceId)
  for (const articleId of changedArticleIds) {
    await jobQueue?.send(
      knowledgeJobNames.articleIngest,
      { workspaceId, articleId },
      { singletonKey: `${workspaceId}:${articleId}` }
    )
  }
}

/** Executes a queued migration import. Re-running the same job is safe because external IDs are upserted. */
export async function processMigrationImport({
  dbClients,
  keyConfig,
  jobQueue,
  workspaceId,
  importId,
  allowlist
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue | null
  workspaceId: string
  importId: string
  allowlist?: string | undefined
}) {
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(migrationImports)
      .where(and(eq(migrationImports.workspaceId, workspaceId), eq(migrationImports.id, importId)))
      .limit(1)
    return found
  })
  if (!row) throw new Error('Migration import not found')
  if (row.status === 'completed' && !row.configEncrypted) {
    return
  }

  await updateImportRow({
    dbClients,
    workspaceId,
    importId,
    patch: { status: 'running', startedAt: row.startedAt ?? new Date(), error: null }
  })

  // Stats accumulate across retries of the same job: a resumed import must report
  // what the job as a whole achieved, not just what its final attempt did.
  const stats = { ...emptyStats(), ...row.statsJson }
  try {
    const config = JSON.parse(
      decryptSecret({ ciphertext: row.configEncrypted, workspaceId, keyConfig })
    ) as { sourceType: 'json' | 'api'; payload?: unknown; api?: MigrationApiConfig }
    if (config.sourceType === 'api' && !config.api) {
      throw new Error('Migration import is missing its API credentials')
    }
    const sourcePayload =
      config.sourceType === 'json'
        ? config.payload
        : await fetchMigrationApiPayload({
            provider: row.provider as MigrationProvider,
            config: config.api as MigrationApiConfig,
            allowlist
          })
    const canonical =
      row.provider === 'intercom'
        ? normalizeIntercomPayload(sourcePayload)
        : normalizeChatwootPayload(sourcePayload)

    const contactIds = new Map<string, string>()
    for (const contact of canonical.contacts) {
      const id = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
        upsertContact({
          tx,
          workspaceId,
          provider: row.provider as MigrationProvider,
          input: contact
        })
      )
      contactIds.set(contact.externalId, id)
      stats.contacts += 1
    }

    for (const conversation of canonical.conversations) {
      let contactId = contactIds.get(conversation.contactExternalId)
      if (!contactId) {
        contactId = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
          upsertContact({
            tx,
            workspaceId,
            provider: row.provider as MigrationProvider,
            input: { externalId: conversation.contactExternalId, name: 'Imported contact' }
          })
        )
        contactIds.set(conversation.contactExternalId, contactId)
        stats.contacts += 1
      }
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
        importConversation({
          tx,
          workspaceId,
          provider: row.provider as MigrationProvider,
          input: conversation,
          contactId,
          stats
        })
      )
    }

    await upsertKbArticles({
      dbClients,
      keyConfig,
      jobQueue,
      workspaceId,
      provider: row.provider as MigrationProvider,
      payload: canonical,
      stats
    })

    await updateImportRow({
      dbClients,
      workspaceId,
      importId,
      patch: {
        status: 'completed',
        configEncrypted: '',
        statsJson: stats,
        completedAt: new Date()
      }
    })
  } catch (error) {
    await updateImportRow({
      dbClients,
      workspaceId,
      importId,
      patch: {
        status: 'failed',
        configEncrypted: '',
        statsJson: stats,
        error: error instanceof Error ? error.message : String(error),
        completedAt: new Date()
      }
    })
    throw error
  }
}
