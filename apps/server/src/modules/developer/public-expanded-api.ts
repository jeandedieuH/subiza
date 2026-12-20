import { createHash, randomBytes } from 'node:crypto'
import { encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  analyticsDailyMetrics,
  analyticsHourlyMetrics,
  and,
  asc,
  attachments,
  channelConnections,
  contacts,
  conversations,
  csatRatings,
  type DbClients,
  desc,
  eq,
  gdprRequests,
  gte,
  inArray,
  kbArticles,
  kbCollections,
  lte,
  teamMembers,
  teams,
  timelineEvents,
  webhookEndpoints,
  withWorkspace,
  workflowDefinitions,
  workflowRuns,
  workspaceLabels
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { type ApiKeyScope, flexibleIdSchema, type PlanFeatureKey, toPublicId } from '@subiza/shared'
import { parseWorkflowYaml, validateWorkflowDefinition, workflowToYaml } from '@subiza/workflows'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { StorageDriver } from '../../libs/storage'
import { cryptographicallyEraseContact } from '../engagement'
import { knowledgeJobNames } from '../knowledge/service'
import { authenticateWorkspaceApiKey } from './service'

const workspaceParamsSchema = z.object({ workspaceId: flexibleIdSchema('workspace') })
const idParamsSchema = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  id: z.string().trim().min(1)
})
const contactGdprParamsSchema = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  contactId: flexibleIdSchema('contact')
})

function uuid(value: string) {
  return value.replace(/^[a-z]+_/i, '').toLowerCase()
}

function hashContent(content: string) {
  return createHash('sha256').update(content).digest('hex')
}

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || crypto.randomUUID().slice(0, 8)
  )
}

function requireRow<T>(row: T | undefined): T {
  if (!row) throw new Error('Database insert did not return a row')
  return row
}

function mapTeam(row: typeof teams.$inferSelect, memberIds: string[] = []) {
  return {
    id: toPublicId('team', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    slug: row.slug,
    name: row.name,
    routingMode: row.routingMode,
    memberIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapLabel(rowInput: typeof workspaceLabels.$inferSelect | undefined) {
  const row = requireRow(rowInput)
  return {
    id: toPublicId('label', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    slug: row.slug,
    title: row.title,
    description: row.description,
    colorHex: row.colorHex,
    showInSidebar: row.showInSidebar,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapCollection(rowInput: typeof kbCollections.$inferSelect | undefined) {
  const row = requireRow(rowInput)
  return {
    id: toPublicId('collection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    parentId: row.parentId ? toPublicId('collection', row.parentId) : null,
    slug: row.slug,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    locale: row.locale,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapArticle(rowInput: typeof kbArticles.$inferSelect | undefined, includeContent = false) {
  const row = requireRow(rowInput)
  return {
    id: toPublicId('article', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    collectionId: toPublicId('collection', row.collectionId),
    slug: row.slug,
    title: row.title,
    ...(includeContent ? { contentMarkdown: row.contentMarkdown } : {}),
    status: row.status,
    locale: row.locale,
    sourceUrl: row.sourceUrl,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapWebhook(rowInput: typeof webhookEndpoints.$inferSelect | undefined) {
  const row = requireRow(rowInput)
  return {
    id: toPublicId('webhook', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    url: row.url,
    events: row.eventsText,
    enabled: row.enabled,
    failureCount: row.failureCount,
    lastDeliveryAt: row.lastDeliveryAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapWorkflow(rowInput: typeof workflowDefinitions.$inferSelect | undefined) {
  const row = requireRow(rowInput)
  return {
    id: toPublicId('workflow', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    triggerType: row.triggerType,
    yamlSource: row.yamlSource,
    definition: row.definitionJson,
    enabled: row.enabled,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapConnection(rowInput: typeof channelConnections.$inferSelect | undefined) {
  const row = requireRow(rowInput)
  let details: Record<string, string> = {}
  try {
    // Config remains encrypted at rest; the public management API intentionally returns only
    // non-secret metadata. Secrets are write-only through POST/PATCH endpoints.
    details = { provider: row.provider, status: row.status }
  } catch {}
  return {
    id: toPublicId('channelConnection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: row.provider,
    name: row.name,
    status: row.status,
    details,
    lastHealthCheckAt: row.lastHealthCheckAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

/**
 * API-key expansion surface for scopes that do not belong to the customer-headless API.
 * Mounted outside the root Elysia type boundary to prevent TS2589 while retaining runtime
 * OpenAPI schemas and the same RLS-backed transaction path as internal modules.
 */
export function createDeveloperExpandedPublicApiModule({
  dbClients,
  keyConfig,
  jobQueue,
  storageDriver,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue | null
  storageDriver?: StorageDriver | undefined
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
}) {
  async function requireScope(request: Request, workspaceId: string, scope: ApiKeyScope) {
    return authenticateWorkspaceApiKey({
      db: dbClients.appDb,
      workspaceId,
      authorization: request.headers.get('authorization'),
      scope
    })
  }

  async function scoped<T>(
    request: Request,
    workspaceId: string,
    scope: ApiKeyScope,
    status: (code: number, body: { error: string }) => unknown,
    run: () => Promise<T>
  ) {
    const auth = await requireScope(request, workspaceId, scope)
    if (!auth) return status(401, { error: 'Invalid or insufficient API key' })

    // Public API keys must not bypass plan entitlements. Feature boundaries are derived
    // from the route family so direct SQL-backed endpoints cannot become a backdoor.
    const pathname = new URL(request.url).pathname
    const feature: PlanFeatureKey | null = pathname.includes('/knowledge/')
      ? 'helpCenter'
      : pathname.includes('/workflows') || pathname.includes('/workflow-runs')
        ? 'workflows'
        : pathname.includes('/integrations')
          ? 'integrations'
          : null
    if (feature && !(await workspaceHasFeature({ dbClients, workspaceId, env, feature }))) {
      return status(403, { error: featureError(feature) })
    }
    return run()
  }

  function channelProviderFeature(provider: string): PlanFeatureKey {
    if (provider === 'whatsapp') return 'whatsapp'
    if (provider.startsWith('email')) return 'emailChannel'
    return 'integrations'
  }

  const upsertLabelBody = z.object({
    slug: z.string().trim().min(1).max(80).optional(),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(1000).optional(),
    colorHex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default('#6366f1'),
    showInSidebar: z.boolean().default(true)
  })
  const collectionBody = z.object({
    parentId: z.string().trim().min(1).optional(),
    slug: z.string().trim().min(1).max(120).optional(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    visibility: z.enum(['public', 'private']).default('public'),
    locale: z.string().trim().min(2).max(20).default('en'),
    sortOrder: z.coerce.number().int().default(0)
  })
  const articleBody = z.object({
    collectionId: z.string().trim().min(1),
    slug: z.string().trim().min(1).max(160).optional(),
    title: z.string().trim().min(1).max(240),
    contentMarkdown: z.string().max(200_000),
    status: z.enum(['draft', 'published']).default('draft'),
    locale: z.string().trim().min(2).max(20).default('en'),
    sourceUrl: z.string().url().optional()
  })
  const workflowBody = z.object({
    name: z.string().trim().min(1).max(160).optional(),
    yamlSource: z.string().max(100_000).optional(),
    definition: z.unknown().optional(),
    enabled: z.boolean().optional()
  })

  const routes = new Elysia({
    name: 'module:developer-expanded-public-api',
    prefix: '/api/v1/public/workspaces'
  })
    .get(
      '/:workspaceId/teams',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'teams:read', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const teamRows = await tx
                .select()
                .from(teams)
                .where(eq(teams.workspaceId, params.workspaceId))
                .orderBy(asc(teams.name))
              const members = await tx
                .select()
                .from(teamMembers)
                .where(eq(teamMembers.workspaceId, params.workspaceId))
              return teamRows.map((row) =>
                mapTeam(
                  row,
                  members
                    .filter((m) => m.teamId === row.id)
                    .map((m) => toPublicId('user', m.userId))
                )
              )
            }
          )
          return { teams: rows }
        })
    )
    .get(
      '/:workspaceId/labels',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'labels:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(workspaceLabels)
                .where(eq(workspaceLabels.workspaceId, params.workspaceId))
                .orderBy(asc(workspaceLabels.title))
          )
          return { labels: rows.map(mapLabel) }
        })
    )
    .post(
      '/:workspaceId/labels',
      { params: workspaceParamsSchema, body: upsertLabelBody },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'labels:manage', status, async () => {
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(workspaceLabels)
                .values({
                  workspaceId: params.workspaceId,
                  slug: body.slug ?? slugify(body.title),
                  title: body.title,
                  description: body.description,
                  colorHex: body.colorHex,
                  showInSidebar: body.showInSidebar
                })
                .returning()
          )
          return status(201, { label: mapLabel(row) })
        })
    )
    .patch(
      '/:workspaceId/labels/:id',
      { params: idParamsSchema, body: upsertLabelBody.partial() },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'labels:manage', status, async () => {
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .update(workspaceLabels)
                .set({
                  ...(body.slug ? { slug: body.slug } : {}),
                  ...(body.title ? { title: body.title } : {}),
                  ...(body.description !== undefined ? { description: body.description } : {}),
                  ...(body.colorHex ? { colorHex: body.colorHex } : {}),
                  ...(body.showInSidebar !== undefined
                    ? { showInSidebar: body.showInSidebar }
                    : {}),
                  updatedAt: new Date()
                })
                .where(
                  and(
                    eq(workspaceLabels.workspaceId, params.workspaceId),
                    eq(workspaceLabels.id, uuid(params.id))
                  )
                )
                .returning()
          )
          if (!row) return status(404, { error: 'Label not found' })
          return { label: mapLabel(row) }
        })
    )
    .delete(
      '/:workspaceId/labels/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'labels:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(workspaceLabels)
                .where(
                  and(
                    eq(workspaceLabels.workspaceId, params.workspaceId),
                    eq(workspaceLabels.id, uuid(params.id))
                  )
                )
                .returning({ id: workspaceLabels.id })
          )
          if (!rows.length) return status(404, { error: 'Label not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/knowledge/collections',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:read', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(kbCollections)
                .where(eq(kbCollections.workspaceId, params.workspaceId))
                .orderBy(asc(kbCollections.sortOrder), asc(kbCollections.title))
          )
          return { collections: rows.map(mapCollection) }
        })
    )
    .post(
      '/:workspaceId/knowledge/collections',
      { params: workspaceParamsSchema, body: collectionBody },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:write', status, async () => {
          if (
            body.visibility === 'private' &&
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'privatePortals'
            }))
          ) {
            return status(403, { error: featureError('privatePortals') })
          }
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(kbCollections)
                .values({
                  workspaceId: params.workspaceId,
                  parentId: body.parentId ? uuid(body.parentId) : null,
                  slug: body.slug ?? slugify(body.title),
                  title: body.title,
                  description: body.description,
                  visibility: body.visibility,
                  locale: body.locale,
                  sortOrder: body.sortOrder
                })
                .returning()
          )
          return status(201, { collection: mapCollection(row) })
        })
    )
    .get(
      '/:workspaceId/knowledge/articles',
      {
        params: workspaceParamsSchema,
        query: z.object({
          collectionId: z.string().optional(),
          status: z.enum(['draft', 'published', 'archived']).optional()
        })
      },
      async ({ params, query, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:read', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(kbArticles)
                .where(
                  and(
                    eq(kbArticles.workspaceId, params.workspaceId),
                    ...(query.collectionId
                      ? [eq(kbArticles.collectionId, uuid(query.collectionId))]
                      : []),
                    ...(query.status ? [eq(kbArticles.status, query.status)] : [])
                  )
                )
                .orderBy(desc(kbArticles.updatedAt))
                .limit(100)
          )
          return { articles: rows.map((row) => mapArticle(row)) }
        })
    )
    .post(
      '/:workspaceId/knowledge/articles',
      { params: workspaceParamsSchema, body: articleBody },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:write', status, async () => {
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(kbArticles)
                .values({
                  workspaceId: params.workspaceId,
                  collectionId: uuid(body.collectionId),
                  slug: body.slug ?? slugify(body.title),
                  title: body.title,
                  contentMarkdown: body.contentMarkdown,
                  contentHash: hashContent(body.contentMarkdown),
                  status: body.status,
                  locale: body.locale,
                  sourceUrl: body.sourceUrl,
                  publishedAt: body.status === 'published' ? new Date() : null
                })
                .returning()
          )
          const articleRow = requireRow(row)
          await jobQueue?.send(
            knowledgeJobNames.articleIngest,
            { workspaceId: params.workspaceId, articleId: articleRow.id },
            { singletonKey: `${params.workspaceId}:${articleRow.id}` }
          )
          return status(201, { article: mapArticle(articleRow, true) })
        })
    )
    .get(
      '/:workspaceId/knowledge/articles/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:read', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(kbArticles)
                .where(
                  and(
                    eq(kbArticles.workspaceId, params.workspaceId),
                    eq(kbArticles.id, uuid(params.id))
                  )
                )
                .limit(1)
          )
          if (!rows[0]) return status(404, { error: 'Article not found' })
          return { article: mapArticle(rows[0], true) }
        })
    )
    .patch(
      '/:workspaceId/knowledge/articles/:id',
      { params: idParamsSchema, body: articleBody.partial() },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:write', status, async () => {
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .update(kbArticles)
                .set({
                  ...(body.collectionId ? { collectionId: uuid(body.collectionId) } : {}),
                  ...(body.slug ? { slug: body.slug } : {}),
                  ...(body.title ? { title: body.title } : {}),
                  ...(body.contentMarkdown !== undefined
                    ? {
                        contentMarkdown: body.contentMarkdown,
                        contentHash: hashContent(body.contentMarkdown),
                        compiledHtmlCache: null
                      }
                    : {}),
                  ...(body.status
                    ? {
                        status: body.status,
                        ...(body.status === 'published' ? { publishedAt: new Date() } : {})
                      }
                    : {}),
                  ...(body.locale ? { locale: body.locale } : {}),
                  ...(body.sourceUrl !== undefined ? { sourceUrl: body.sourceUrl } : {}),
                  updatedAt: new Date()
                })
                .where(
                  and(
                    eq(kbArticles.workspaceId, params.workspaceId),
                    eq(kbArticles.id, uuid(params.id))
                  )
                )
                .returning()
          )
          if (!row) return status(404, { error: 'Article not found' })
          if (body.contentMarkdown !== undefined)
            await jobQueue?.send(
              knowledgeJobNames.articleIngest,
              { workspaceId: params.workspaceId, articleId: row.id },
              { singletonKey: `${params.workspaceId}:${row.id}` }
            )
          return { article: mapArticle(row, true) }
        })
    )
    .delete(
      '/:workspaceId/knowledge/articles/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'knowledge:write', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(kbArticles)
                .where(
                  and(
                    eq(kbArticles.workspaceId, params.workspaceId),
                    eq(kbArticles.id, uuid(params.id))
                  )
                )
                .returning({ id: kbArticles.id })
          )
          if (!rows.length) return status(404, { error: 'Article not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/analytics/dashboard',
      {
        params: workspaceParamsSchema,
        query: z.object({
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional(),
          granularity: z.enum(['hour', 'day']).default('day'),
          channel: z.string().optional()
        })
      },
      async ({ params, query, request, status }) =>
        scoped(request, params.workspaceId, 'analytics:read', status, async () => {
          const to = query.to ? new Date(query.to) : new Date()
          const from = query.from
            ? new Date(query.from)
            : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000)
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              if (query.granularity === 'hour') {
                return tx
                  .select()
                  .from(analyticsHourlyMetrics)
                  .where(
                    and(
                      eq(analyticsHourlyMetrics.workspaceId, params.workspaceId),
                      gte(analyticsHourlyMetrics.bucketHour, from),
                      lte(analyticsHourlyMetrics.bucketHour, to),
                      ...(query.channel ? [eq(analyticsHourlyMetrics.channel, query.channel)] : [])
                    )
                  )
                  .orderBy(asc(analyticsHourlyMetrics.bucketHour))
              }
              return tx
                .select()
                .from(analyticsDailyMetrics)
                .where(
                  and(
                    eq(analyticsDailyMetrics.workspaceId, params.workspaceId),
                    gte(analyticsDailyMetrics.bucketDay, from),
                    lte(analyticsDailyMetrics.bucketDay, to),
                    ...(query.channel ? [eq(analyticsDailyMetrics.channel, query.channel)] : [])
                  )
                )
                .orderBy(asc(analyticsDailyMetrics.bucketDay))
            }
          )
          return {
            range: {
              from: from.toISOString(),
              to: to.toISOString(),
              granularity: query.granularity
            },
            series: rows.map((row) => ({
              bucketStart: ('bucketHour' in row ? row.bucketHour : row.bucketDay).toISOString(),
              channel: row.channel,
              conversationsOpened: row.conversationsOpened,
              conversationsResolved: row.conversationsResolved,
              aiDeflected: row.aiDeflected,
              humanEscalated: row.humanEscalated,
              avgFirstResponseMs: row.frtCount ? Math.round(row.frtSumMs / row.frtCount) : null,
              avgResolutionMs: row.resCount ? Math.round(row.resSumMs / row.resCount) : null,
              slaMetCount: row.slaMetCount,
              slaBreachCount: row.slaBreachCount,
              aiTokensTotal: row.aiTokensTotal,
              aiCostUsd: row.aiCostUsdSum,
              csatAverage: row.csatCount ? row.csatSum / row.csatCount : null,
              csatCount: row.csatCount
            }))
          }
        })
    )
    .get(
      '/:workspaceId/webhooks',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'webhooks:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(webhookEndpoints)
                .where(eq(webhookEndpoints.workspaceId, params.workspaceId))
                .orderBy(desc(webhookEndpoints.createdAt))
          )
          return { webhooks: rows.map(mapWebhook) }
        })
    )
    .post(
      '/:workspaceId/webhooks',
      {
        params: workspaceParamsSchema,
        body: z.object({
          url: z.string().url(),
          events: z.array(z.string().trim().min(1)).min(1),
          enabled: z.boolean().default(true)
        })
      },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'webhooks:manage', status, async () => {
          if (
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'integrations'
            }))
          ) {
            return status(403, { error: featureError('integrations') })
          }
          const signingSecret = `whsec_${randomBytes(32).toString('base64url')}`
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(webhookEndpoints)
                .values({
                  workspaceId: params.workspaceId,
                  url: body.url,
                  eventsText: body.events,
                  enabled: body.enabled,
                  signingSecretEncrypted: encryptSecret({
                    plaintext: signingSecret,
                    workspaceId: params.workspaceId,
                    keyConfig
                  })
                })
                .returning()
          )
          return status(201, { webhook: mapWebhook(row), signingSecret })
        })
    )
    .patch(
      '/:workspaceId/webhooks/:id',
      {
        params: idParamsSchema,
        body: z.object({
          url: z.string().url().optional(),
          events: z.array(z.string().trim().min(1)).min(1).optional(),
          enabled: z.boolean().optional(),
          rotateSecret: z.boolean().default(false)
        })
      },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'webhooks:manage', status, async () => {
          if (
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'integrations'
            }))
          ) {
            return status(403, { error: featureError('integrations') })
          }
          const signingSecret = body.rotateSecret
            ? `whsec_${randomBytes(32).toString('base64url')}`
            : null
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .update(webhookEndpoints)
                .set({
                  ...(body.url ? { url: body.url } : {}),
                  ...(body.events ? { eventsText: body.events } : {}),
                  ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
                  ...(signingSecret
                    ? {
                        signingSecretEncrypted: encryptSecret({
                          plaintext: signingSecret,
                          workspaceId: params.workspaceId,
                          keyConfig
                        })
                      }
                    : {}),
                  updatedAt: new Date()
                })
                .where(
                  and(
                    eq(webhookEndpoints.workspaceId, params.workspaceId),
                    eq(webhookEndpoints.id, uuid(params.id))
                  )
                )
                .returning()
          )
          if (!row) return status(404, { error: 'Webhook not found' })
          return { webhook: mapWebhook(row), ...(signingSecret ? { signingSecret } : {}) }
        })
    )
    .delete(
      '/:workspaceId/webhooks/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'webhooks:manage', status, async () => {
          if (
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'integrations'
            }))
          ) {
            return status(403, { error: featureError('integrations') })
          }
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(webhookEndpoints)
                .where(
                  and(
                    eq(webhookEndpoints.workspaceId, params.workspaceId),
                    eq(webhookEndpoints.id, uuid(params.id))
                  )
                )
                .returning({ id: webhookEndpoints.id })
          )
          if (!rows.length) return status(404, { error: 'Webhook not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/workflows',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'workflows:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(workflowDefinitions)
                .where(eq(workflowDefinitions.workspaceId, params.workspaceId))
                .orderBy(desc(workflowDefinitions.createdAt))
          )
          return { workflows: rows.map(mapWorkflow) }
        })
    )
    .post(
      '/:workspaceId/workflows',
      { params: workspaceParamsSchema, body: workflowBody },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'workflows:manage', status, async () => {
          const parsed = body.yamlSource
            ? parseWorkflowYaml(body.yamlSource)
            : validateWorkflowDefinition(body.definition)
          if (!parsed.valid || !parsed.definition)
            return status(422, { error: parsed.errors.join('; ') || 'Invalid workflow definition' })
          const definition = parsed.definition
          const usesTeamRouting = definition.actions.some(
            (action) =>
              action.type === 'assign_team' &&
              (action.strategy === 'round_robin' || action.strategy === 'load_balanced')
          )
          if (
            usesTeamRouting &&
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'teamRouting'
            }))
          ) {
            return status(403, { error: featureError('teamRouting') })
          }
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(workflowDefinitions)
                .values({
                  workspaceId: params.workspaceId,
                  name: body.name ?? definition.name,
                  triggerType: definition.trigger,
                  yamlSource: workflowToYaml(definition),
                  definitionJson: definition,
                  enabled: body.enabled ?? definition.enabled
                })
                .returning()
          )
          return status(201, { workflow: mapWorkflow(row) })
        })
    )
    .patch(
      '/:workspaceId/workflows/:id',
      { params: idParamsSchema, body: workflowBody },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'workflows:manage', status, async () => {
          const parsed = body.yamlSource
            ? parseWorkflowYaml(body.yamlSource)
            : validateWorkflowDefinition(body.definition)
          if (!parsed.valid || !parsed.definition)
            return status(422, { error: parsed.errors.join('; ') || 'Invalid workflow definition' })
          const definition = parsed.definition
          const usesTeamRouting = definition.actions.some(
            (action) =>
              action.type === 'assign_team' &&
              (action.strategy === 'round_robin' || action.strategy === 'load_balanced')
          )
          if (
            usesTeamRouting &&
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature: 'teamRouting'
            }))
          ) {
            return status(403, { error: featureError('teamRouting') })
          }
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const existing = await tx
                .select()
                .from(workflowDefinitions)
                .where(
                  and(
                    eq(workflowDefinitions.workspaceId, params.workspaceId),
                    eq(workflowDefinitions.id, uuid(params.id))
                  )
                )
                .limit(1)
              if (!existing[0]) return []
              return tx
                .update(workflowDefinitions)
                .set({
                  name: body.name ?? definition.name,
                  triggerType: definition.trigger,
                  yamlSource: workflowToYaml(definition),
                  definitionJson: definition,
                  enabled: body.enabled ?? definition.enabled,
                  version: existing[0].version + 1,
                  updatedAt: new Date()
                })
                .where(eq(workflowDefinitions.id, existing[0].id))
                .returning()
            }
          )
          if (!row) return status(404, { error: 'Workflow not found' })
          return { workflow: mapWorkflow(row) }
        })
    )
    .delete(
      '/:workspaceId/workflows/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'workflows:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(workflowDefinitions)
                .where(
                  and(
                    eq(workflowDefinitions.workspaceId, params.workspaceId),
                    eq(workflowDefinitions.id, uuid(params.id))
                  )
                )
                .returning({ id: workflowDefinitions.id })
          )
          if (!rows.length) return status(404, { error: 'Workflow not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/workflow-runs',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'workflows:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(workflowRuns)
                .where(eq(workflowRuns.workspaceId, params.workspaceId))
                .orderBy(desc(workflowRuns.createdAt))
                .limit(100)
          )
          return {
            runs: rows.map((row) => ({
              id: row.id,
              workspaceId: toPublicId('workspace', row.workspaceId),
              workflowId: toPublicId('workflow', row.workflowId),
              triggerType: row.triggerType,
              conversationId: row.conversationId
                ? toPublicId('conversation', row.conversationId)
                : null,
              timelineEventId: row.timelineEventId
                ? toPublicId('event', row.timelineEventId)
                : null,
              status: row.status,
              actionResults: row.actionResultsJson,
              error: row.error,
              createdAt: row.createdAt.toISOString(),
              completedAt: row.completedAt?.toISOString() ?? null
            }))
          }
        })
    )
    .get(
      '/:workspaceId/channels',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'channels:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(channelConnections)
                .where(eq(channelConnections.workspaceId, params.workspaceId))
                .orderBy(desc(channelConnections.createdAt))
          )
          return { channels: rows.map(mapConnection) }
        })
    )
    .post(
      '/:workspaceId/channels',
      {
        params: workspaceParamsSchema,
        body: z.object({
          provider: z.string().trim().min(1).max(80),
          name: z.string().trim().min(1).max(120),
          config: z.record(z.string(), z.unknown())
        })
      },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'channels:manage', status, async () => {
          const feature = channelProviderFeature(body.provider)
          if (
            !(await workspaceHasFeature({
              dbClients,
              workspaceId: params.workspaceId,
              env,
              feature
            }))
          ) {
            return status(403, { error: featureError(feature) })
          }
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(channelConnections)
                .values({
                  workspaceId: params.workspaceId,
                  provider: body.provider,
                  name: body.name,
                  configEncrypted: encryptSecret({
                    plaintext: JSON.stringify(body.config),
                    workspaceId: params.workspaceId,
                    keyConfig
                  }),
                  status: 'active'
                })
                .returning()
          )
          return status(201, { channel: mapConnection(row) })
        })
    )
    .delete(
      '/:workspaceId/channels/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'channels:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(channelConnections)
                .where(
                  and(
                    eq(channelConnections.workspaceId, params.workspaceId),
                    eq(channelConnections.id, uuid(params.id))
                  )
                )
                .returning({ id: channelConnections.id })
          )
          if (!rows.length) return status(404, { error: 'Channel connection not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/integrations',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'integrations:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(channelConnections)
                .where(
                  and(
                    eq(channelConnections.workspaceId, params.workspaceId),
                    inArray(channelConnections.provider, ['slack', 'discord', 'github', 'linear'])
                  )
                )
                .orderBy(desc(channelConnections.createdAt))
          )
          return { integrations: rows.map(mapConnection) }
        })
    )
    .post(
      '/:workspaceId/integrations',
      {
        params: workspaceParamsSchema,
        body: z.object({
          provider: z.enum(['slack', 'discord', 'github', 'linear']),
          name: z.string().trim().min(1).max(120),
          config: z.record(z.string(), z.unknown())
        })
      },
      async ({ params, body, request, status }) =>
        scoped(request, params.workspaceId, 'integrations:manage', status, async () => {
          const [row] = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .insert(channelConnections)
                .values({
                  workspaceId: params.workspaceId,
                  provider: body.provider,
                  name: body.name,
                  configEncrypted: encryptSecret({
                    plaintext: JSON.stringify(body.config),
                    workspaceId: params.workspaceId,
                    keyConfig
                  }),
                  status: 'active'
                })
                .returning()
          )
          return status(201, { integration: mapConnection(row) })
        })
    )
    .delete(
      '/:workspaceId/integrations/:id',
      { params: idParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'integrations:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .delete(channelConnections)
                .where(
                  and(
                    eq(channelConnections.workspaceId, params.workspaceId),
                    eq(channelConnections.id, uuid(params.id)),
                    inArray(channelConnections.provider, ['slack', 'discord', 'github', 'linear'])
                  )
                )
                .returning({ id: channelConnections.id })
          )
          if (!rows.length) return status(404, { error: 'Integration not found' })
          return { ok: true }
        })
    )
    .get(
      '/:workspaceId/gdpr/requests',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'gdpr:manage', status, async () => {
          const rows = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            (tx) =>
              tx
                .select()
                .from(gdprRequests)
                .where(eq(gdprRequests.workspaceId, params.workspaceId))
                .orderBy(desc(gdprRequests.createdAt))
                .limit(100)
          )
          return {
            requests: rows.map((row) => ({
              id: row.id,
              workspaceId: toPublicId('workspace', row.workspaceId),
              contactId: toPublicId('contact', row.contactId),
              requestType: row.requestType,
              status: row.status,
              error: row.error,
              createdAt: row.createdAt.toISOString(),
              completedAt: row.completedAt?.toISOString() ?? null
            }))
          }
        })
    )
    .post(
      '/:workspaceId/contacts/:contactId/gdpr/export',
      { params: contactGdprParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'gdpr:manage', status, async () => {
          const exported = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const [contact] = await tx
                .select()
                .from(contacts)
                .where(
                  and(
                    eq(contacts.workspaceId, params.workspaceId),
                    eq(contacts.id, params.contactId)
                  )
                )
                .limit(1)
              if (!contact) return null
              const convos = await tx
                .select()
                .from(conversations)
                .where(
                  and(
                    eq(conversations.workspaceId, params.workspaceId),
                    eq(conversations.contactId, params.contactId)
                  )
                )
              const ids = convos.map((row) => row.id)
              const events = ids.length
                ? await tx
                    .select()
                    .from(timelineEvents)
                    .where(
                      and(
                        eq(timelineEvents.workspaceId, params.workspaceId),
                        inArray(timelineEvents.conversationId, ids),
                        eq(timelineEvents.visibility, 'public')
                      )
                    )
                : []
              const files = ids.length
                ? await tx
                    .select()
                    .from(attachments)
                    .where(
                      and(
                        eq(attachments.workspaceId, params.workspaceId),
                        inArray(attachments.conversationId, ids)
                      )
                    )
                : []
              const ratings = await tx
                .select()
                .from(csatRatings)
                .where(
                  and(
                    eq(csatRatings.workspaceId, params.workspaceId),
                    eq(csatRatings.contactId, params.contactId)
                  )
                )
              await tx.insert(gdprRequests).values({
                workspaceId: params.workspaceId,
                contactId: params.contactId,
                requestType: 'export',
                status: 'completed',
                payloadJson: { conversationCount: convos.length, eventCount: events.length },
                completedAt: new Date()
              })
              return {
                exportedAt: new Date().toISOString(),
                contact,
                conversations: convos,
                timelineEvents: events,
                attachments: files,
                csatRatings: ratings
              }
            }
          )
          if (!exported) return status(404, { error: 'Contact not found' })
          return { export: exported }
        })
    )
    .post(
      '/:workspaceId/contacts/:contactId/gdpr/erasure',
      { params: contactGdprParamsSchema },
      async ({ params, request, status }) =>
        scoped(request, params.workspaceId, 'gdpr:manage', status, async () => {
          const existing = await withWorkspace(
            { db: dbClients.appDb, workspaceId: params.workspaceId },
            async (tx) => {
              const [contact] = await tx
                .select({ id: contacts.id })
                .from(contacts)
                .where(
                  and(
                    eq(contacts.workspaceId, params.workspaceId),
                    eq(contacts.id, params.contactId)
                  )
                )
                .limit(1)
              if (!contact) return null
              await tx.insert(gdprRequests).values({
                workspaceId: params.workspaceId,
                contactId: params.contactId,
                requestType: 'erasure',
                status: 'processing',
                payloadJson: {}
              })
              return contact
            }
          )
          if (!existing) return status(404, { error: 'Contact not found' })
          const erasure = await cryptographicallyEraseContact({
            dbClients,
            storageDriver,
            workspaceId: params.workspaceId,
            contactId: params.contactId
          })
          await withWorkspace({ db: dbClients.appDb, workspaceId: params.workspaceId }, (tx) =>
            tx
              .update(gdprRequests)
              .set({
                status: 'completed',
                payloadJson: erasure,
                completedAt: new Date(),
                updatedAt: new Date()
              })
              .where(
                and(
                  eq(gdprRequests.workspaceId, params.workspaceId),
                  eq(gdprRequests.contactId, params.contactId),
                  eq(gdprRequests.status, 'processing')
                )
              )
          )
          return { erasure }
        })
    )

  return routes as unknown as Elysia
}
