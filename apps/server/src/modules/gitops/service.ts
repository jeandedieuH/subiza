import { createHash } from 'node:crypto'
import { encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  and,
  type DbClients,
  eq,
  kbArticles,
  kbCollections,
  kbSources,
  withWorkspace,
  workflowDefinitions
} from '@subiza/db'
import type {
  DocsSyncInput,
  DocsSyncResult,
  WorkflowDefinition,
  WorkflowSyncInput,
  WorkflowSyncResult
} from '@subiza/shared'
import { parseWorkflowYaml, validateWorkflowDefinition, workflowToYaml } from '@subiza/workflows'
import { featureError } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import { invalidateHelpCenterCache } from '../help-center/service'
import { knowledgeJobNames } from '../knowledge/service'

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

interface UpsertedArticle {
  id: string
  changed: boolean
}

/** Synchronizes a local/docs-as-code folder into the Help Center using stable file paths. */
export async function syncDocsToKnowledge({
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
  input: DocsSyncInput
}): Promise<DocsSyncResult> {
  const encryptedSourceConfig = encryptSecret({
    plaintext: JSON.stringify({ type: 'cli_gitops' }),
    workspaceId,
    keyConfig
  })

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    let [source] = await tx
      .select()
      .from(kbSources)
      .where(and(eq(kbSources.workspaceId, workspaceId), eq(kbSources.type, 'cli_gitops')))
      .limit(1)
    if (!source) {
      const [created] = await tx
        .insert(kbSources)
        .values({
          workspaceId,
          type: 'cli_gitops',
          name: 'CLI GitOps',
          configEncrypted: encryptedSourceConfig,
          syncStatus: 'ready',
          lastSyncedAt: now
        })
        .returning()
      source = created
    } else {
      ;[source] = await tx
        .update(kbSources)
        .set({ syncStatus: 'ready', lastSyncedAt: now, lastError: null, updatedAt: now })
        .where(eq(kbSources.id, source.id))
        .returning()
    }
    if (!source) throw new Error('Unable to upsert CLI GitOps knowledge source')

    const collectionSlug = input.collection.slug ?? slugify(input.collection.title)
    let [collection] = await tx
      .select()
      .from(kbCollections)
      .where(
        and(eq(kbCollections.workspaceId, workspaceId), eq(kbCollections.slug, collectionSlug))
      )
      .limit(1)
    if (!collection) {
      const [created] = await tx
        .insert(kbCollections)
        .values({
          workspaceId,
          slug: collectionSlug,
          title: input.collection.title,
          description: input.collection.description ?? null,
          visibility: input.collection.visibility,
          locale: input.collection.locale,
          sortOrder: input.collection.sortOrder
        })
        .returning()
      collection = created
    } else {
      ;[collection] = await tx
        .update(kbCollections)
        .set({
          title: input.collection.title,
          description: input.collection.description ?? null,
          visibility: input.collection.visibility,
          locale: input.collection.locale,
          sortOrder: input.collection.sortOrder,
          updatedAt: now
        })
        .where(eq(kbCollections.id, collection.id))
        .returning()
    }
    if (!collection) throw new Error('Unable to upsert documentation collection')

    const documents: DocsSyncResult['documents'] = []
    const ingestArticleIds: string[] = []
    let createdCount = 0
    let updatedCount = 0
    let unchangedCount = 0

    for (const document of input.documents) {
      const articleSlug = document.slug ?? slugify(document.title)
      const contentHash = hashContent(document.contentMarkdown)
      const [existing] = await tx
        .select()
        .from(kbArticles)
        .where(
          and(
            eq(kbArticles.workspaceId, workspaceId),
            eq(kbArticles.sourceId, source.id),
            eq(kbArticles.gitSourcePath, document.path)
          )
        )
        .limit(1)
      const [sameSlug] = existing
        ? [undefined]
        : await tx
            .select()
            .from(kbArticles)
            .where(
              and(
                eq(kbArticles.workspaceId, workspaceId),
                eq(kbArticles.collectionId, collection.id),
                eq(kbArticles.slug, articleSlug)
              )
            )
            .limit(1)
      const current = existing ?? sameSlug
      let action: 'created' | 'updated' | 'unchanged'
      let article: UpsertedArticle

      if (!current) {
        const [inserted] = await tx
          .insert(kbArticles)
          .values({
            workspaceId,
            collectionId: collection.id,
            sourceId: source.id,
            slug: articleSlug,
            title: document.title,
            contentMarkdown: document.contentMarkdown,
            contentHash,
            status: document.status,
            locale: document.locale,
            gitSourcePath: document.path,
            sourceUrl: document.sourceUrl ?? null,
            publishedAt: document.status === 'published' ? now : null
          })
          .returning({ id: kbArticles.id })
        if (!inserted) throw new Error(`Unable to create article for ${document.path}`)
        article = { id: inserted.id, changed: true }
        action = 'created'
        createdCount += 1
      } else {
        const metadataChanged =
          current.title !== document.title ||
          current.slug !== articleSlug ||
          current.collectionId !== collection.id ||
          current.status !== document.status ||
          current.locale !== document.locale ||
          current.gitSourcePath !== document.path ||
          current.sourceUrl !== (document.sourceUrl ?? null)
        const changed = current.contentHash !== contentHash || metadataChanged
        if (changed) {
          const [updated] = await tx
            .update(kbArticles)
            .set({
              collectionId: collection.id,
              sourceId: source.id,
              slug: articleSlug,
              title: document.title,
              contentMarkdown: document.contentMarkdown,
              contentHash,
              compiledHtmlCache: null,
              status: document.status,
              locale: document.locale,
              gitSourcePath: document.path,
              sourceUrl: document.sourceUrl ?? null,
              publishedAt:
                document.status === 'published'
                  ? (current.publishedAt ?? now)
                  : current.publishedAt,
              updatedAt: now
            })
            .where(eq(kbArticles.id, current.id))
            .returning({ id: kbArticles.id })
          article = { id: updated?.id ?? current.id, changed: true }
          action = 'updated'
          updatedCount += 1
        } else {
          article = { id: current.id, changed: false }
          action = 'unchanged'
          unchangedCount += 1
        }
      }

      if (article.changed) ingestArticleIds.push(article.id)
      documents.push({ path: document.path, articleId: article.id, action })
    }

    return {
      collectionId: collection.id,
      sourceId: source.id,
      created: createdCount,
      updated: updatedCount,
      unchanged: unchangedCount,
      documents,
      ingestArticleIds
    }
  })

  if (result.created + result.updated > 0) invalidateHelpCenterCache(workspaceId)
  for (const articleId of result.ingestArticleIds) {
    await jobQueue?.send(
      knowledgeJobNames.articleIngest,
      { workspaceId, articleId },
      { singletonKey: `${workspaceId}:${articleId}` }
    )
  }

  const { ingestArticleIds: _ingestArticleIds, ...response } = result
  return response
}

/** Validates every workflow before writing anything, then upserts by workflow name. */
export async function syncWorkflowDefinitions({
  dbClients,
  workspaceId,
  input,
  allowTeamRouting = true
}: {
  dbClients: DbClients
  workspaceId: string
  input: WorkflowSyncInput
  allowTeamRouting?: boolean
}): Promise<WorkflowSyncResult> {
  const validated = input.workflows.map((item, index) => {
    const result = item.yamlSource
      ? parseWorkflowYaml(item.yamlSource)
      : validateWorkflowDefinition(item.definition)
    if (!result.valid || !result.definition) {
      throw new Error(`Workflow ${index + 1}: ${result.errors.join('; ')}`)
    }
    const def = result.definition as WorkflowDefinition
    if (
      !allowTeamRouting &&
      def.actions.some(
        (action) =>
          action.type === 'assign_team' &&
          (action.strategy === 'round_robin' || action.strategy === 'load_balanced')
      )
    ) {
      throw new Error(featureError('teamRouting'))
    }
    return {
      definition: def,
      enabled: item.enabled ?? result.definition.enabled
    }
  })

  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const existingRows = await tx
      .select()
      .from(workflowDefinitions)
      .where(eq(workflowDefinitions.workspaceId, workspaceId))
    const now = new Date()
    const seenNames = new Set<string>()
    const existingByName = new Map(existingRows.map((row) => [row.name, row]))
    const results: WorkflowSyncResult['workflows'] = []
    let createdCount = 0
    let updatedCount = 0
    let unchangedCount = 0

    for (const item of validated) {
      const definition = item.definition
      const yamlSource = workflowToYaml(definition)
      seenNames.add(definition.name)
      const existing = existingByName.get(definition.name)
      if (!existing) {
        const [created] = await tx
          .insert(workflowDefinitions)
          .values({
            workspaceId,
            name: definition.name,
            triggerType: definition.trigger,
            yamlSource,
            definitionJson: definition,
            enabled: item.enabled,
            createdByUserId: null,
            createdAt: now,
            updatedAt: now
          })
          .returning()
        if (!created) throw new Error(`Unable to create workflow ${definition.name}`)
        existingByName.set(definition.name, created)
        results.push({ id: created.id, name: definition.name, action: 'created' })
        createdCount += 1
        continue
      }

      const unchanged = existing.yamlSource === yamlSource && existing.enabled === item.enabled
      if (unchanged) {
        results.push({ id: existing.id, name: definition.name, action: 'unchanged' })
        unchangedCount += 1
        continue
      }

      await tx
        .update(workflowDefinitions)
        .set({
          triggerType: definition.trigger,
          yamlSource,
          definitionJson: definition,
          enabled: item.enabled,
          version: existing.version + 1,
          updatedAt: now
        })
        .where(eq(workflowDefinitions.id, existing.id))
      results.push({ id: existing.id, name: definition.name, action: 'updated' })
      updatedCount += 1
    }

    let disabledCount = 0
    if (input.prune) {
      for (const row of existingRows) {
        if (!seenNames.has(row.name) && row.enabled) {
          await tx
            .update(workflowDefinitions)
            .set({ enabled: false, updatedAt: now })
            .where(eq(workflowDefinitions.id, row.id))
          disabledCount += 1
        }
      }
    }

    return {
      created: createdCount,
      updated: updatedCount,
      unchanged: unchangedCount,
      disabled: disabledCount,
      workflows: results
    }
  })
}
