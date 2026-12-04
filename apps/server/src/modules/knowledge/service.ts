import { createHash } from 'node:crypto'
import { decryptSecret, encryptSecret } from '@subiza/auth'
import {
  and,
  asc,
  type DbClients,
  desc,
  eq,
  kbArticles,
  kbChunkEmbeddings,
  kbChunks,
  kbCollections,
  kbReindexJobs,
  kbSources,
  sql,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  chunkMarkdown,
  crawlKbSource,
  createEmbeddingClient,
  extractPdfText,
  fetchGithubMarkdownDocuments,
  modelKey,
  renderMarkdownToSafeHtml
} from '@subiza/kb'
import type {
  CreateKbArticleInput,
  CreateKbCollectionInput,
  CreateKbSourceInput,
  EmbeddingConfig,
  GithubKbSourceConfig,
  KbArticleDetailDto,
  KbArticleSummaryDto,
  KbCollectionDto,
  KbReindexJobDto,
  KbSearchInput,
  KbSearchResultDto,
  KbSourceDto,
  UpdateKbArticleInput,
  UpdateKbCollectionInput,
  UrlCrawlerKbSourceConfig
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import { resolveEffectiveEmbeddingConfig } from '../ai/managed-runtime'
import { invalidateHelpCenterCache } from '../help-center/service'
import { requireWorkspaceAccess } from '../workspaces/service'

const KB_ARTICLE_INGEST_JOB = 'kb.article.ingest'
const KB_SOURCE_SYNC_JOB = 'kb.source.sync'
const KB_REINDEX_JOB = 'kb.reindex'

export const knowledgeJobNames = {
  articleIngest: KB_ARTICLE_INGEST_JOB,
  sourceSync: KB_SOURCE_SYNC_JOB,
  reindex: KB_REINDEX_JOB
} as const

function encryptKbJson({
  payload,
  workspaceId,
  encryptionKey
}: {
  payload: unknown
  workspaceId: string
  encryptionKey: string
}): string {
  return encryptSecret({
    plaintext: JSON.stringify(payload),
    workspaceId,
    keyConfig: { currentKeyHex: encryptionKey }
  })
}

function decryptKbJson<T>({
  encryptedPayload,
  workspaceId,
  encryptionKey
}: {
  encryptedPayload: string
  workspaceId: string
  encryptionKey: string
}): T {
  const plaintext = decryptSecret({
    ciphertext: encryptedPayload,
    workspaceId,
    keyConfig: { currentKeyHex: encryptionKey }
  })
  return JSON.parse(plaintext) as T
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 110) || 'untitled'
  )
}

function hashContent(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function collectionDto(row: typeof kbCollections.$inferSelect): KbCollectionDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    parentId: row.parentId,
    slug: row.slug,
    title: row.title,
    description: row.description,
    visibility: row.visibility as KbCollectionDto['visibility'],
    locale: row.locale,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function articleDto(
  row: typeof kbArticles.$inferSelect,
  detail = false
): KbArticleSummaryDto | KbArticleDetailDto {
  const base = {
    id: row.id,
    workspaceId: row.workspaceId,
    collectionId: row.collectionId,
    sourceId: row.sourceId,
    slug: row.slug,
    title: row.title,
    status: row.status as KbArticleSummaryDto['status'],
    locale: row.locale,
    gitSourcePath: row.gitSourcePath,
    sourceUrl: row.sourceUrl,
    publishedAt: iso(row.publishedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
  if (!detail) return base
  return {
    ...base,
    contentMarkdown: row.contentMarkdown,
    compiledHtmlCache: row.compiledHtmlCache,
    contentHash: row.contentHash
  }
}

function sourceDto(row: typeof kbSources.$inferSelect, encryptionKey: string): KbSourceDto {
  let config: Record<string, unknown> = {}
  try {
    const decrypted = decryptKbJson<Record<string, unknown>>({
      encryptedPayload: row.configEncrypted,
      workspaceId: row.workspaceId,
      encryptionKey
    })
    config = { ...decrypted }
    delete config.token
    delete config.webhookSecret
    delete config.apiKey
    if ('token' in decrypted) config.hasToken = true
    if ('webhookSecret' in decrypted) config.hasWebhookSecret = true
  } catch {
    config = { type: row.type, configurationError: true }
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    type: row.type as KbSourceDto['type'],
    name: row.name,
    syncStatus: row.syncStatus as KbSourceDto['syncStatus'],
    lastSyncedAt: iso(row.lastSyncedAt),
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    config
  }
}

function reindexDto(row: typeof kbReindexJobs.$inferSelect): KbReindexJobDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    targetModelId: row.targetModelId,
    targetDimensions: row.targetDimensions,
    status: row.status as KbReindexJobDto['status'],
    totalChunks: row.totalChunks,
    processedChunks: row.processedChunks,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: iso(row.completedAt)
  }
}

async function requireKbAccess({
  db,
  workspaceId,
  userId,
  role = 'agent'
}: {
  db: DbClients['appDb']
  workspaceId: string
  userId: string
  role?: 'viewer' | 'agent' | 'admin' | 'owner'
}) {
  return requireWorkspaceAccess({ db, workspaceId, userId, requiredRole: role })
}

export async function listKbCollections({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(kbCollections)
      .where(eq(kbCollections.workspaceId, workspaceId))
      .orderBy(asc(kbCollections.sortOrder), asc(kbCollections.title))
  )
  return { ok: true as const, collections: rows.map(collectionDto) }
}

export async function createKbCollection({
  dbClients,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  input: CreateKbCollectionInput
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(kbCollections)
      .values({
        workspaceId,
        parentId: input.parentId ?? null,
        slug: input.slug ?? slugify(input.title),
        title: input.title,
        description: input.description ?? null,
        visibility: input.visibility,
        locale: input.locale,
        sortOrder: input.sortOrder
      })
      .returning()
    if (!created) throw new Error('Failed to create collection')
    return created
  })
  return { ok: true as const, collection: collectionDto(row) }
}

export async function updateKbCollection({
  dbClients,
  workspaceId,
  userId,
  collectionId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  collectionId: string
  input: UpdateKbCollectionInput
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(kbCollections)
      .set({
        ...(input.title ? { title: input.title } : {}),
        ...(input.slug ? { slug: input.slug } : {}),
        ...(input.description !== undefined ? { description: input.description ?? null } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.visibility ? { visibility: input.visibility } : {}),
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        updatedAt: new Date()
      })
      .where(and(eq(kbCollections.workspaceId, workspaceId), eq(kbCollections.id, collectionId)))
      .returning()
    return updated
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Collection not found' }
  return { ok: true as const, collection: collectionDto(row) }
}

export async function listKbArticles({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(kbArticles)
      .where(eq(kbArticles.workspaceId, workspaceId))
      .orderBy(desc(kbArticles.updatedAt))
      .limit(500)
  )
  return { ok: true as const, articles: rows.map((row) => articleDto(row) as KbArticleSummaryDto) }
}

export async function getKbArticle({
  dbClients,
  workspaceId,
  userId,
  articleId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  articleId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(kbArticles)
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.id, articleId)))
      .limit(1)
    return found
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Article not found' }
  return { ok: true as const, article: articleDto(row, true) as KbArticleDetailDto }
}

async function enqueueArticle(jobQueue: JobQueue | null, workspaceId: string, articleId: string) {
  await jobQueue?.send(
    KB_ARTICLE_INGEST_JOB,
    { workspaceId, articleId },
    { singletonKey: `${workspaceId}:${articleId}` }
  )
}

export async function createKbArticle({
  dbClients,
  jobQueue,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  input: CreateKbArticleInput
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const publishedAt = input.status === 'published' ? new Date() : null
    const [created] = await tx
      .insert(kbArticles)
      .values({
        workspaceId,
        collectionId: input.collectionId,
        slug: input.slug ?? slugify(input.title),
        title: input.title,
        contentMarkdown: input.contentMarkdown,
        contentHash: hashContent(input.contentMarkdown),
        status: input.status,
        locale: input.locale,
        publishedAt
      })
      .returning()
    return created
  })
  if (!row) throw new Error('Failed to create article')
  invalidateHelpCenterCache(workspaceId)
  await enqueueArticle(jobQueue, workspaceId, row.id)
  return { ok: true as const, article: articleDto(row, true) as KbArticleDetailDto }
}

export async function updateKbArticle({
  dbClients,
  jobQueue,
  workspaceId,
  userId,
  articleId,
  input
}: {
  dbClients: DbClients
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  articleId: string
  input: UpdateKbArticleInput
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const contentChanged = input.contentMarkdown !== undefined
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(kbArticles)
      .set({
        ...(input.collectionId ? { collectionId: input.collectionId } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.slug ? { slug: input.slug } : {}),
        ...(input.contentMarkdown
          ? {
              contentMarkdown: input.contentMarkdown,
              contentHash: hashContent(input.contentMarkdown),
              compiledHtmlCache: null
            }
          : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.status === 'published' ? { publishedAt: new Date() } : {}),
        updatedAt: new Date()
      })
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.id, articleId)))
      .returning()
    return updated
  })
  if (!row) return { ok: false as const, statusCode: 404 as const, error: 'Article not found' }
  invalidateHelpCenterCache(workspaceId)
  if (contentChanged) await enqueueArticle(jobQueue, workspaceId, row.id)
  return { ok: true as const, article: articleDto(row, true) as KbArticleDetailDto }
}

export async function deleteKbArticle({
  dbClients,
  workspaceId,
  userId,
  articleId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  articleId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(kbArticles)
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.id, articleId)))
      .returning({ id: kbArticles.id })
  )
  if (rows.length === 0)
    return { ok: false as const, statusCode: 404 as const, error: 'Article not found' }
  invalidateHelpCenterCache(workspaceId)
  return { ok: true as const }
}

export async function listKbSources({
  dbClients,
  encryptionKey,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  encryptionKey: string
  workspaceId: string
  userId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(kbSources)
      .where(eq(kbSources.workspaceId, workspaceId))
      .orderBy(desc(kbSources.createdAt))
  )
  return { ok: true as const, sources: rows.map((row) => sourceDto(row, encryptionKey)) }
}

export async function createKbSource({
  dbClients,
  encryptionKey,
  jobQueue,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  encryptionKey: string
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  input: CreateKbSourceInput
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(kbSources)
      .values({
        workspaceId,
        type: input.config.type,
        name: input.name,
        configEncrypted: encryptKbJson({ payload: input.config, workspaceId, encryptionKey })
      })
      .returning()
    return created
  })
  if (!row) throw new Error('Failed to create source')
  if (input.config.type === 'github' || input.config.type === 'url_crawler') {
    await jobQueue?.send(
      KB_SOURCE_SYNC_JOB,
      { workspaceId, sourceId: row.id },
      { singletonKey: `${workspaceId}:${row.id}` }
    )
  }
  return { ok: true as const, source: sourceDto(row, encryptionKey) }
}

export async function queueKbSourceSync({
  dbClients,
  jobQueue,
  workspaceId,
  userId,
  sourceId
}: {
  dbClients: DbClients
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  sourceId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  await jobQueue?.send(
    KB_SOURCE_SYNC_JOB,
    { workspaceId, sourceId },
    { singletonKey: `${workspaceId}:${sourceId}` }
  )
  return { ok: true as const }
}

async function readEmbeddingConfig(
  dbClients: DbClients,
  workspaceId: string,
  encryptionKey: string
): Promise<EmbeddingConfig | null> {
  const [workspace] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!workspace?.aiConfigEncrypted) return null
  try {
    const payload = decryptKbJson<{ knowledgeEmbedding?: EmbeddingConfig }>({
      encryptedPayload: workspace.aiConfigEncrypted,
      workspaceId,
      encryptionKey
    })
    return payload.knowledgeEmbedding ?? null
  } catch {
    return null
  }
}

export async function getKbEmbeddingConfig({
  dbClients,
  encryptionKey,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  encryptionKey: string
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'> | undefined
  workspaceId: string
  userId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const resolved = env
    ? await resolveEffectiveEmbeddingConfig({
        dbClients,
        keyConfig: { currentKeyHex: encryptionKey },
        env,
        workspaceId
      })
    : { config: await readEmbeddingConfig(dbClients, workspaceId, encryptionKey), managed: false }
  const config = resolved.config
  return {
    ok: true as const,
    managed: resolved.managed,
    embedding: config
      ? {
          provider: config.provider,
          model: config.model,
          dimensions: config.dimensions,
          baseUrl: config.baseUrl,
          hasApiKey: Boolean(config.apiKey)
        }
      : null
  }
}

export async function saveKbEmbeddingConfig({
  dbClients,
  encryptionKey,
  jobQueue,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  encryptionKey: string
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  input: EmbeddingConfig
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'admin' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  const [workspace] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1)
  if (!workspace)
    return { ok: false as const, statusCode: 404 as const, error: 'Workspace not found' }

  let existing: Record<string, unknown> = {}
  try {
    if (workspace.aiConfigEncrypted)
      existing = decryptKbJson<Record<string, unknown>>({
        encryptedPayload: workspace.aiConfigEncrypted,
        workspaceId,
        encryptionKey
      })
  } catch {}
  const existingEmbedding = existing.knowledgeEmbedding as EmbeddingConfig | undefined
  const effectiveInput =
    !input.apiKey && existingEmbedding?.apiKey
      ? { ...input, apiKey: existingEmbedding.apiKey }
      : input
  const encrypted = encryptKbJson({
    payload: { ...existing, knowledgeEmbedding: effectiveInput },
    workspaceId,
    encryptionKey
  })
  await dbClients.adminDb
    .update(workspaces)
    .set({ aiConfigEncrypted: encrypted, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId))

  const job = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const countRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(kbChunks)
      .where(eq(kbChunks.workspaceId, workspaceId))
    const [created] = await tx
      .insert(kbReindexJobs)
      .values({
        workspaceId,
        targetModelId: modelKey(input),
        targetDimensions: input.dimensions,
        targetConfigEncrypted: encryptKbJson({
          payload: effectiveInput,
          workspaceId,
          encryptionKey
        }),
        status: 'queued',
        totalChunks: countRows[0]?.count ?? 0
      })
      .returning()
    return created
  })
  if (!job) throw new Error('Failed to create reindex job')
  await jobQueue?.send(
    KB_REINDEX_JOB,
    { workspaceId, jobId: job.id },
    { singletonKey: `${workspaceId}:reindex` }
  )
  return { ok: true as const, job: reindexDto(job) }
}

export async function listKbReindexJobs({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId, role: 'viewer' })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(kbReindexJobs)
      .where(eq(kbReindexJobs.workspaceId, workspaceId))
      .orderBy(desc(kbReindexJobs.createdAt))
      .limit(20)
  )
  return { ok: true as const, jobs: rows.map(reindexDto) }
}

export async function ingestKbArticle({
  dbClients,
  encryptionKey,
  env,
  workspaceId,
  articleId
}: {
  dbClients: DbClients
  encryptionKey: string
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'> | undefined
  workspaceId: string
  articleId: string
}) {
  const article = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(kbArticles)
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.id, articleId)))
      .limit(1)
    return found
  })
  if (!article) return

  const html =
    article.compiledHtmlCache ?? (await renderMarkdownToSafeHtml(article.contentMarkdown))
  const chunks = chunkMarkdown({ markdown: article.contentMarkdown })
  const chunkRows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .delete(kbChunks)
      .where(and(eq(kbChunks.workspaceId, workspaceId), eq(kbChunks.articleId, articleId)))
    await tx
      .update(kbArticles)
      .set({ compiledHtmlCache: html, updatedAt: new Date() })
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.id, articleId)))
    if (chunks.length === 0) return []
    return tx
      .insert(kbChunks)
      .values(
        chunks.map((chunk) => ({
          workspaceId,
          articleId,
          chunkIndex: chunk.chunkIndex,
          headingPath: chunk.headingPath,
          contentText: chunk.contentText,
          tokenCount: chunk.tokenCount
        }))
      )
      .returning()
  })

  invalidateHelpCenterCache(workspaceId)

  const resolved = env
    ? await resolveEffectiveEmbeddingConfig({
        dbClients,
        keyConfig: { currentKeyHex: encryptionKey },
        env,
        workspaceId
      })
    : { config: await readEmbeddingConfig(dbClients, workspaceId, encryptionKey), managed: false }
  const config = resolved.config
  if (!config || chunkRows.length === 0) return
  const client = createEmbeddingClient(config)
  const key = modelKey(config)

  for (let index = 0; index < chunkRows.length; index += 16) {
    const batch = chunkRows.slice(index, index + 16)
    const vectors = await client.embed(batch.map((chunk) => chunk.contentText))
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      for (let vectorIndex = 0; vectorIndex < batch.length; vectorIndex += 1) {
        const chunk = batch[vectorIndex]
        const embedding = vectors[vectorIndex]
        if (!chunk || !embedding) continue
        await tx
          .insert(kbChunkEmbeddings)
          .values({
            workspaceId,
            chunkId: chunk.id,
            modelId: key,
            dimensions: config.dimensions,
            embedding,
            isActive: true
          })
          .onConflictDoUpdate({
            target: [
              kbChunkEmbeddings.workspaceId,
              kbChunkEmbeddings.chunkId,
              kbChunkEmbeddings.modelId
            ],
            set: { embedding, dimensions: config.dimensions, isActive: true }
          })
      }
    })
  }
}

export async function uploadKbPdf({
  dbClients,
  encryptionKey,
  jobQueue,
  workspaceId,
  userId,
  file,
  collectionId
}: {
  dbClients: DbClients
  encryptionKey: string
  jobQueue: JobQueue | null
  workspaceId: string
  userId: string
  file: File
  collectionId?: string | undefined
}) {
  if (!(await requireKbAccess({ db: dbClients.appDb, workspaceId, userId })))
    return { ok: false as const, statusCode: 403 as const, error: 'Forbidden' }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length > 10 * 1024 * 1024)
    return { ok: false as const, statusCode: 422 as const, error: 'PDF exceeds 10 MiB limit' }
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46))
    return { ok: false as const, statusCode: 422 as const, error: 'File is not a valid PDF' }
  const extraction = await extractPdfText(bytes)
  if (!extraction.text)
    return {
      ok: false as const,
      statusCode: 422 as const,
      error: 'PDF contains no extractable text'
    }

  const targetCollectionId =
    collectionId ??
    (await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [existing] = await tx
        .select()
        .from(kbCollections)
        .where(and(eq(kbCollections.workspaceId, workspaceId), eq(kbCollections.slug, 'documents')))
        .limit(1)
      if (existing) return existing.id
      const [created] = await tx
        .insert(kbCollections)
        .values({ workspaceId, slug: 'documents', title: 'Documents', visibility: 'private' })
        .returning()
      if (!created) throw new Error('Failed to create collection')
      return created.id
    }))

  const title = file.name.replace(/\.pdf$/i, '')
  const markdown = `# ${title}\n\n${extraction.text}`
  const created = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [source] = await tx
      .insert(kbSources)
      .values({
        workspaceId,
        type: 'pdf_upload',
        name: file.name,
        configEncrypted: encryptKbJson({
          payload: { type: 'pdf_upload', filename: file.name },
          workspaceId,
          encryptionKey
        })
      })
      .returning()
    if (!source) throw new Error('Failed to create PDF source')
    const [article] = await tx
      .insert(kbArticles)
      .values({
        workspaceId,
        collectionId: targetCollectionId,
        sourceId: source.id,
        slug: `${slugify(title)}-${Date.now().toString(36)}`,
        title,
        contentMarkdown: markdown,
        contentHash: hashContent(markdown),
        status: 'published',
        publishedAt: new Date()
      })
      .returning()
    if (!source || !article) throw new Error('Failed to create uploaded document')
    return { source, article }
  })
  await enqueueArticle(jobQueue, workspaceId, created.article.id)
  return {
    ok: true as const,
    article: articleDto(created.article, true) as KbArticleDetailDto,
    sourceId: created.source.id
  }
}

export async function syncKbSource({
  dbClients,
  encryptionKey,
  jobQueue,
  workspaceId,
  sourceId
}: {
  dbClients: DbClients
  encryptionKey: string
  jobQueue: JobQueue | null
  workspaceId: string
  sourceId: string
}) {
  const source = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(kbSources)
      .where(and(eq(kbSources.workspaceId, workspaceId), eq(kbSources.id, sourceId)))
      .limit(1)
    return found
  })
  if (!source) return

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(kbSources)
      .set({ syncStatus: 'syncing', lastError: null, updatedAt: new Date() })
      .where(eq(kbSources.id, sourceId))
  })

  try {
    const config = decryptKbJson<GithubKbSourceConfig | UrlCrawlerKbSourceConfig>({
      encryptedPayload: source.configEncrypted,
      workspaceId,
      encryptionKey
    })
    const documents =
      config.type === 'github'
        ? (await fetchGithubMarkdownDocuments({ config })).map((doc) => ({
            path: doc.path,
            title: doc.title,
            markdown: doc.markdown,
            sourceUrl: doc.sourceUrl
          }))
        : (await crawlKbSource({ config })).map((page) => ({
            path: page.url,
            title: page.title,
            markdown: page.markdown,
            sourceUrl: page.url
          }))

    const collectionId = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const collectionSlug = slugify(source.name)
      const [existing] = await tx
        .select()
        .from(kbCollections)
        .where(
          and(eq(kbCollections.workspaceId, workspaceId), eq(kbCollections.slug, collectionSlug))
        )
        .limit(1)
      if (existing) return existing.id
      const [created] = await tx
        .insert(kbCollections)
        .values({ workspaceId, slug: collectionSlug, title: source.name, visibility: 'public' })
        .returning()
      if (!created) throw new Error('Failed to create imported article')
      return created.id
    })

    for (const document of documents) {
      const articleId = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        const contentHash = hashContent(document.markdown)
        const slug = slugify(document.title)
        const [existing] = await tx
          .select()
          .from(kbArticles)
          .where(
            and(
              eq(kbArticles.workspaceId, workspaceId),
              eq(kbArticles.sourceId, sourceId),
              eq(kbArticles.gitSourcePath, document.path)
            )
          )
          .limit(1)
        if (existing) {
          if (existing.contentHash !== contentHash) {
            await tx
              .update(kbArticles)
              .set({
                title: document.title,
                contentMarkdown: document.markdown,
                contentHash,
                compiledHtmlCache: null,
                sourceUrl: document.sourceUrl,
                updatedAt: new Date()
              })
              .where(eq(kbArticles.id, existing.id))
          }
          return existing.id
        }
        const [created] = await tx
          .insert(kbArticles)
          .values({
            workspaceId,
            collectionId,
            sourceId,
            slug: `${slug}-${Date.now().toString(36)}`,
            title: document.title,
            contentMarkdown: document.markdown,
            contentHash,
            status: 'published',
            gitSourcePath: document.path,
            sourceUrl: document.sourceUrl,
            publishedAt: new Date()
          })
          .returning()
        if (!created) throw new Error('Failed to create imported article')
        return created.id
      })
      await enqueueArticle(jobQueue, workspaceId, articleId)
    }

    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(kbSources)
        .set({
          syncStatus: 'ready',
          lastSyncedAt: new Date(),
          lastError: null,
          updatedAt: new Date()
        })
        .where(eq(kbSources.id, sourceId))
    })
  } catch (error) {
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(kbSources)
        .set({
          syncStatus: 'error',
          lastError: error instanceof Error ? error.message : String(error),
          updatedAt: new Date()
        })
        .where(eq(kbSources.id, sourceId))
    })
    throw error
  }
}

function vectorLiteral(vector: number[]): string {
  if (!vector.every((value) => Number.isFinite(value)))
    throw new Error('Embedding vector contains non-finite values')
  return `[${vector.join(',')}]`
}

export async function searchKnowledgeBase({
  dbClients,
  encryptionKey,
  env,
  workspaceId,
  input
}: {
  dbClients: DbClients
  encryptionKey: string
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'AI_GATEWAY_API_KEY'> | undefined
  workspaceId: string
  input: KbSearchInput
}): Promise<KbSearchResultDto[]> {
  const resolved = env
    ? await resolveEffectiveEmbeddingConfig({
        dbClients,
        keyConfig: { currentKeyHex: encryptionKey },
        env,
        workspaceId
      })
    : { config: await readEmbeddingConfig(dbClients, workspaceId, encryptionKey), managed: false }
  const config = resolved.config
  const key = config ? modelKey(config) : null
  let queryVector: string | null = null
  if (config && key) {
    const [vector] = await createEmbeddingClient(config).embed([input.query])
    queryVector = vector ? vectorLiteral(vector) : null
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (!queryVector || !config || !key) {
      const result = await tx.execute(sql`
        SELECT c.id AS "chunkId", a.id AS "articleId", col.id AS "collectionId", a.title AS "articleTitle", a.slug AS "articleSlug", col.slug AS "collectionSlug", c.heading_path AS "headingPath", left(c.content_text, 420) AS excerpt,
          ts_rank(c.search_tsv, plainto_tsquery('english', ${input.query}))::float8 AS score,
          NULL::int AS "semanticRank", 1 AS "lexicalRank"
        FROM kb_chunks c
        JOIN kb_articles a ON a.id = c.article_id
        JOIN kb_collections col ON col.id = a.collection_id
        WHERE c.workspace_id = ${workspaceId}
          AND a.status = 'published'
          AND (${input.includePrivate}::boolean OR col.visibility = 'public')
          AND (c.search_tsv @@ plainto_tsquery('english', ${input.query}) OR c.content_text ILIKE '%' || ${input.query} || '%')
        ORDER BY score DESC
        LIMIT ${input.limit}
      `)
      return result.rows
    }

    const vectorSql = sql.raw(`'${queryVector}'::halfvec(${config.dimensions})`)
    const result = await tx.execute(sql`
      WITH semantic AS (
        SELECT e.chunk_id, ROW_NUMBER() OVER (ORDER BY e.embedding <=> ${vectorSql}) AS rank
        FROM kb_chunk_embeddings e
        WHERE e.workspace_id = ${workspaceId} AND e.model_id = ${key} AND e.is_active = true AND e.dimensions = ${config.dimensions}
        ORDER BY e.embedding <=> ${vectorSql}
        LIMIT 100
      ), lexical AS (
        SELECT c.id AS chunk_id, ROW_NUMBER() OVER (ORDER BY ts_rank(c.search_tsv, plainto_tsquery('english', ${input.query})) DESC) AS rank
        FROM kb_chunks c
        WHERE c.workspace_id = ${workspaceId}
          AND (c.search_tsv @@ plainto_tsquery('english', ${input.query}) OR c.content_text ILIKE '%' || ${input.query} || '%')
        ORDER BY ts_rank(c.search_tsv, plainto_tsquery('english', ${input.query})) DESC
        LIMIT 100
      ), candidates AS (
        SELECT chunk_id, rank, 'semantic'::text AS source FROM semantic
        UNION ALL
        SELECT chunk_id, rank, 'lexical'::text AS source FROM lexical
      ), scored AS (
        SELECT chunk_id,
          SUM(CASE WHEN source = 'semantic' THEN 0.7 / (60 + rank) ELSE 0.3 / (60 + rank) END) AS score,
          MIN(CASE WHEN source = 'semantic' THEN rank END)::int AS semantic_rank,
          MIN(CASE WHEN source = 'lexical' THEN rank END)::int AS lexical_rank
        FROM candidates GROUP BY chunk_id
      )
      SELECT c.id AS "chunkId", a.id AS "articleId", col.id AS "collectionId", a.title AS "articleTitle", a.slug AS "articleSlug", col.slug AS "collectionSlug", c.heading_path AS "headingPath", left(c.content_text, 420) AS excerpt,
        s.score::float8 AS score, s.semantic_rank AS "semanticRank", s.lexical_rank AS "lexicalRank"
      FROM scored s
      JOIN kb_chunks c ON c.id = s.chunk_id
      JOIN kb_articles a ON a.id = c.article_id
      JOIN kb_collections col ON col.id = a.collection_id
      WHERE a.status = 'published' AND (${input.includePrivate}::boolean OR col.visibility = 'public')
      ORDER BY s.score DESC
      LIMIT ${input.limit}
    `)
    return result.rows
  })

  return rows.map((row) => {
    const item = row as Record<string, unknown>
    return {
      chunkId: String(item.chunkId),
      articleId: String(item.articleId),
      collectionId: String(item.collectionId),
      articleTitle: String(item.articleTitle),
      articleSlug: String(item.articleSlug),
      collectionSlug: String(item.collectionSlug),
      headingPath: item.headingPath ? String(item.headingPath) : null,
      excerpt: String(item.excerpt),
      score: Number(item.score ?? 0),
      semanticRank: item.semanticRank == null ? null : Number(item.semanticRank),
      lexicalRank: item.lexicalRank == null ? null : Number(item.lexicalRank)
    }
  })
}

export async function processKbReindexJob({
  dbClients,
  encryptionKey,
  workspaceId,
  jobId
}: {
  dbClients: DbClients
  encryptionKey: string
  workspaceId: string
  jobId: string
}) {
  const job = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(kbReindexJobs)
      .where(and(eq(kbReindexJobs.workspaceId, workspaceId), eq(kbReindexJobs.id, jobId)))
      .limit(1)
    return found
  })
  if (!job || job.status === 'completed') return

  const config = decryptKbJson<EmbeddingConfig>({
    encryptedPayload: job.targetConfigEncrypted,
    workspaceId,
    encryptionKey
  })
  const client = createEmbeddingClient(config)
  const targetModel = job.targetModelId
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(kbReindexJobs)
      .set({ status: 'running', updatedAt: new Date() })
      .where(eq(kbReindexJobs.id, jobId))
  })

  try {
    const chunks = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      tx
        .select()
        .from(kbChunks)
        .where(eq(kbChunks.workspaceId, workspaceId))
        .orderBy(asc(kbChunks.createdAt))
    )
    for (let index = 0; index < chunks.length; index += 16) {
      const batch = chunks.slice(index, index + 16)
      const vectors = await client.embed(batch.map((chunk) => chunk.contentText))
      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        for (let vectorIndex = 0; vectorIndex < batch.length; vectorIndex += 1) {
          const chunk = batch[vectorIndex]
          const embedding = vectors[vectorIndex]
          if (!chunk || !embedding) continue
          await tx
            .insert(kbChunkEmbeddings)
            .values({
              workspaceId,
              chunkId: chunk.id,
              modelId: targetModel,
              dimensions: config.dimensions,
              embedding,
              // Progressive activation avoids a semantic-search outage while the reindex is running.
              isActive: true
            })
            .onConflictDoUpdate({
              target: [
                kbChunkEmbeddings.workspaceId,
                kbChunkEmbeddings.chunkId,
                kbChunkEmbeddings.modelId
              ],
              set: { embedding, dimensions: config.dimensions, isActive: true }
            })
        }
        await tx
          .update(kbReindexJobs)
          .set({
            processedChunks: Math.min(index + batch.length, chunks.length),
            updatedAt: new Date()
          })
          .where(eq(kbReindexJobs.id, jobId))
      })
    }

    // Atomic cutover: new vectors become active before old vectors are deactivated.
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(kbChunkEmbeddings)
        .set({ isActive: true })
        .where(
          and(
            eq(kbChunkEmbeddings.workspaceId, workspaceId),
            eq(kbChunkEmbeddings.modelId, targetModel)
          )
        )
      await tx
        .update(kbChunkEmbeddings)
        .set({ isActive: false })
        .where(
          and(
            eq(kbChunkEmbeddings.workspaceId, workspaceId),
            sql`${kbChunkEmbeddings.modelId} <> ${targetModel}`
          )
        )
      await tx
        .delete(kbChunkEmbeddings)
        .where(
          and(eq(kbChunkEmbeddings.workspaceId, workspaceId), eq(kbChunkEmbeddings.isActive, false))
        )
      await tx
        .update(kbReindexJobs)
        .set({
          status: 'completed',
          completedAt: new Date(),
          updatedAt: new Date(),
          processedChunks: chunks.length,
          totalChunks: chunks.length
        })
        .where(eq(kbReindexJobs.id, jobId))
    })
  } catch (error) {
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(kbReindexJobs)
        .set({
          status: 'failed',
          metadataJson: { failure: error instanceof Error ? error.message : String(error) },
          updatedAt: new Date()
        })
        .where(eq(kbReindexJobs.id, jobId))
    })
    throw error
  }
}

export async function verifyGithubWebhookAndQueueSync({
  dbClients,
  encryptionKey,
  jobQueue,
  workspaceId,
  sourceId,
  signature,
  payload
}: {
  dbClients: DbClients
  encryptionKey: string
  jobQueue: JobQueue | null
  workspaceId: string
  sourceId: string
  signature: string | null
  payload: string
}): Promise<boolean> {
  const source = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [found] = await tx
      .select()
      .from(kbSources)
      .where(and(eq(kbSources.workspaceId, workspaceId), eq(kbSources.id, sourceId)))
      .limit(1)
    return found
  })
  if (!source) return false
  const config = decryptKbJson<{ webhookSecret?: string }>({
    encryptedPayload: source.configEncrypted,
    workspaceId,
    encryptionKey
  })
  if (!config.webhookSecret || !signature?.startsWith('sha256=')) return false
  const { createHmac, timingSafeEqual } = await import('node:crypto')
  const expected = createHmac('sha256', config.webhookSecret).update(payload).digest('hex')
  const actual = signature.slice('sha256='.length)
  if (
    expected.length !== actual.length ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(actual))
  )
    return false
  await jobQueue?.send(
    KB_SOURCE_SYNC_JOB,
    { workspaceId, sourceId },
    { singletonKey: `${workspaceId}:${sourceId}` }
  )
  return true
}
