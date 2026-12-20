import type { KeyRingConfig, SubizaAuth } from '@subiza/auth'
import { type DbClients, eq, kbPortals } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { isValidUuid, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import { buildDownloadResponse } from '../../libs/file-response'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { translateMessageOrText } from '../ai/copilot'
import { canReadPrivate } from '../help-center/service'
import { fetchPublicKbMediaAsset, uploadKbMediaAsset } from './media'
import { KnowledgeModel } from './model'
import {
  bulkKbArticles,
  createKbArticle,
  createKbCollection,
  createKbPortal,
  createKbSource,
  deleteKbArticle,
  deleteKbCollection,
  deleteKbPortal,
  getKbArticle,
  getKbEmbeddingConfig,
  listKbArticles,
  listKbCollections,
  listKbPortals,
  listKbReindexJobs,
  listKbSources,
  queueKbSourceSync,
  saveKbEmbeddingConfig,
  searchKnowledgeBase,
  updateKbArticle,
  updateKbCollection,
  updateKbPortal,
  uploadKbPdf,
  verifyGithubWebhookAndQueueSync,
  verifyKbPortalDomain
} from './service'

export function createKnowledgeModule({
  dbClients,
  auth,
  authPlugin,
  jobQueue,
  env,
  keyConfig,
  realtimeHub,
  storageDriver
}: {
  dbClients: DbClients
  auth?: SubizaAuth | undefined
  authPlugin: ReturnType<typeof createAuthPlugin>
  jobQueue: JobQueue | null
  env: AppEnv
  keyConfig?: KeyRingConfig | undefined
  realtimeHub: RealtimeHub
  storageDriver: StorageDriver
}) {
  const keys = keyConfig ?? { currentKeyHex: env.SUBIZA_ENCRYPTION_KEY }
  return new Elysia({ name: 'module:knowledge' })
    .use(authPlugin)
    .onBeforeHandle(async ({ params, request, status }) => {
      const pathname = new URL(request.url).pathname
      if (!pathname.includes('/api/v1/workspaces/') || !pathname.includes('/kb')) return
      const raw = (params as { workspaceId?: string }).workspaceId
      if (!raw) return
      const workspaceId =
        safeParsePublicId('workspace', raw) ?? (isValidUuid(raw) ? raw.toLowerCase() : null)
      if (!workspaceId) return
      if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'helpCenter' }))) {
        return status(403, { error: featureError('helpCenter') })
      }
    })
    .post(
      '/api/v1/workspaces/:workspaceId/kb/media',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.mediaUploadBody,
        response: {
          201: KnowledgeModel.mediaResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          422: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await uploadKbMediaAsset({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          userId: user.id,
          portalId: body.portalId,
          altText: body.altText,
          file: body.file
        })
        return result.ok
          ? status(201, result.data)
          : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/public/kb-media/:mediaId',
      { params: KnowledgeModel.publicMediaParams },
      async ({ params, request, status }) => {
        const result = await fetchPublicKbMediaAsset({
          dbClients,
          storageDriver,
          mediaId: params.mediaId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        const { workspaceId, portalId } = result.data
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId,
            env,
            feature: 'helpCenter'
          }))
        ) {
          return status(403, { error: featureError('helpCenter') })
        }

        let isPrivate = false
        if (portalId) {
          const [portal] = await dbClients.adminDb
            .select({ visibility: kbPortals.visibility })
            .from(kbPortals)
            .where(eq(kbPortals.id, portalId))
            .limit(1)
          isPrivate = portal?.visibility === 'private'
        }
        if (isPrivate) {
          if (!auth) return status(401, { error: 'Sign in required' })
          const allowed = await canReadPrivate({
            auth,
            dbClients,
            request,
            workspaceId,
            portalId,
            env
          })
          if (!allowed) return status(401, { error: 'Sign in required' })
        }

        return buildDownloadResponse({
          ...result.data,
          request,
          cacheControl: isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable'
        })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/portals',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.portalsResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listKbPortals({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { portals: result.portals }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/portals',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.createPortalBody,
        response: {
          201: KnowledgeModel.portalResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          409: KnowledgeModel.errorResponse,
          422: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createKbPortal({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          input: body
        })
        return result.ok
          ? status(201, { portal: result.portal })
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/api/v1/workspaces/:workspaceId/kb/portals/:portalId',
      {
        requireAuth: true,
        params: KnowledgeModel.portalParams,
        body: KnowledgeModel.updatePortalBody,
        response: {
          200: KnowledgeModel.portalResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse,
          409: KnowledgeModel.errorResponse,
          422: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateKbPortal({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          portalId: params.portalId,
          env,
          input: body
        })
        return result.ok
          ? { portal: result.portal }
          : status(result.statusCode, { error: result.error })
      }
    )
    .delete(
      '/api/v1/workspaces/:workspaceId/kb/portals/:portalId',
      {
        requireAuth: true,
        params: KnowledgeModel.portalParams,
        response: {
          200: KnowledgeModel.acceptedResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteKbPortal({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          portalId: params.portalId
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/portals/:portalId/verify-domain',
      {
        requireAuth: true,
        params: KnowledgeModel.portalParams
      },
      async ({ params, user, status }) => {
        const result = await verifyKbPortalDomain({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          portalId: params.portalId,
          env
        })
        return result.ok
          ? { verified: result.verified, portal: result.portal }
          : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/collections',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.collectionsResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listKbCollections({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { collections: result.collections }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/collections',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.createCollectionBody,
        response: {
          201: KnowledgeModel.collectionResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createKbCollection({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          input: body
        })
        return result.ok
          ? status(201, { collection: result.collection })
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/api/v1/workspaces/:workspaceId/kb/collections/:collectionId',
      {
        requireAuth: true,
        params: KnowledgeModel.collectionParams,
        body: KnowledgeModel.updateCollectionBody,
        response: {
          200: KnowledgeModel.collectionResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateKbCollection({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          collectionId: params.collectionId,
          input: body
        })
        return result.ok
          ? { collection: result.collection }
          : status(result.statusCode, { error: result.error })
      }
    )
    .delete(
      '/api/v1/workspaces/:workspaceId/kb/collections/:collectionId',
      {
        requireAuth: true,
        params: KnowledgeModel.collectionParams,
        response: {
          200: KnowledgeModel.acceptedResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteKbCollection({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          collectionId: params.collectionId
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/articles',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.articlesResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listKbArticles({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { articles: result.articles }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/articles',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.createArticleBody,
        response: {
          201: KnowledgeModel.articleResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createKbArticle({
          dbClients,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok
          ? status(201, { article: result.article })
          : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/articles/:articleId',
      {
        requireAuth: true,
        params: KnowledgeModel.articleParams,
        response: {
          200: KnowledgeModel.articleResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getKbArticle({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          articleId: params.articleId
        })
        return result.ok
          ? { article: result.article }
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/api/v1/workspaces/:workspaceId/kb/articles/:articleId',
      {
        requireAuth: true,
        params: KnowledgeModel.articleParams,
        body: KnowledgeModel.updateArticleBody,
        response: {
          200: KnowledgeModel.articleResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateKbArticle({
          dbClients,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          articleId: params.articleId,
          input: body
        })
        return result.ok
          ? { article: result.article }
          : status(result.statusCode, { error: result.error })
      }
    )
    .delete(
      '/api/v1/workspaces/:workspaceId/kb/articles/:articleId',
      {
        requireAuth: true,
        params: KnowledgeModel.articleParams,
        response: {
          200: KnowledgeModel.acceptedResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteKbArticle({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          articleId: params.articleId
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/articles/bulk',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.bulkArticlesBody,
        response: {
          200: KnowledgeModel.bulkResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await bulkKbArticles({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok
          ? { affected: result.affected }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/articles/:articleId/translate',
      {
        requireAuth: true,
        params: KnowledgeModel.articleParams,
        body: KnowledgeModel.translateArticleBody,
        response: {
          201: KnowledgeModel.articleResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse,
          422: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const source = await getKbArticle({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          articleId: params.articleId
        })
        if (!source.ok) return status(source.statusCode, { error: source.error })
        const translated = await translateMessageOrText({
          dbClients,
          realtimeHub,
          keyConfig: keys,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: { text: source.article.contentMarkdown, targetLocale: body.targetLocale }
        })
        if (!translated.ok) return status(translated.statusCode, { error: translated.error })
        const created = await createKbArticle({
          dbClients,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: {
            collectionId: source.article.collectionId,
            portalId: source.article.portalId,
            slug: `${source.article.slug}-${body.targetLocale.toLowerCase()}`,
            title: `${source.article.title} (${body.targetLocale})`,
            contentMarkdown: translated.data.translatedText,
            status: body.publish ? 'published' : 'draft',
            locale: body.targetLocale,
            translationGroupId: source.article.translationGroupId ?? source.article.id,
            noindex: source.article.noindex
          }
        })
        return created.ok
          ? status(201, { article: created.article })
          : status(created.statusCode, { error: created.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/documents',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.uploadBody,
        response: {
          201: KnowledgeModel.articleResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          422: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await uploadKbPdf({
          dbClients,
          keyConfig: keys,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          file: body.file,
          collectionId: body.collectionId
        })
        return result.ok
          ? status(201, { article: result.article })
          : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/sources',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.sourcesResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listKbSources({
          dbClients,
          keyConfig: keys,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { sources: result.sources }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/sources',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.createSourceBody,
        response: {
          201: KnowledgeModel.sourceResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createKbSource({
          dbClients,
          keyConfig: keys,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok
          ? status(201, { source: result.source })
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/sources/:sourceId/sync',
      {
        requireAuth: true,
        params: KnowledgeModel.sourceParams,
        response: {
          202: KnowledgeModel.acceptedResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await queueKbSourceSync({
          dbClients,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          sourceId: params.sourceId
        })
        return result.ok
          ? status(202, { ok: true })
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/webhooks/github/:workspaceId/:sourceId',
      {
        params: KnowledgeModel.sourceParams,
        response: {
          202: KnowledgeModel.acceptedResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, request, status }) => {
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: params.workspaceId,
            env,
            feature: 'helpCenter'
          }))
        ) {
          return status(403, { error: featureError('helpCenter') })
        }
        const payload = await request.text()
        const ok = await verifyGithubWebhookAndQueueSync({
          dbClients,
          keyConfig: keys,
          jobQueue,
          workspaceId: params.workspaceId,
          sourceId: params.sourceId,
          signature: request.headers.get('x-hub-signature-256'),
          payload
        })
        return ok
          ? status(202, { ok: true })
          : status(401, { error: 'Invalid GitHub webhook signature' })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/embedding',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.embeddingResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getKbEmbeddingConfig({
          dbClients,
          keyConfig: keys,
          env,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { embedding: result.embedding, managed: result.managed }
          : status(result.statusCode, { error: result.error })
      }
    )
    .put(
      '/api/v1/workspaces/:workspaceId/kb/embedding',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.embeddingBody,
        response: {
          202: KnowledgeModel.reindexResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse,
          404: KnowledgeModel.errorResponse,
          409: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await saveKbEmbeddingConfig({
          dbClients,
          keyConfig: keys,
          env,
          jobQueue,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok
          ? status(202, { job: result.job })
          : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/kb/reindex-jobs',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        response: {
          200: KnowledgeModel.reindexListResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listKbReindexJobs({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok
          ? { jobs: result.jobs }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/kb/search',
      {
        requireAuth: true,
        params: KnowledgeModel.workspaceParams,
        body: KnowledgeModel.searchBody,
        response: {
          200: KnowledgeModel.searchResponse,
          401: KnowledgeModel.errorResponse,
          403: KnowledgeModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (
          !(
            await listKbCollections({ dbClients, workspaceId: params.workspaceId, userId: user.id })
          ).ok
        )
          return status(403, { error: 'Forbidden' })
        const results = await searchKnowledgeBase({
          dbClients,
          keyConfig: keys,
          env,
          workspaceId: params.workspaceId,
          input: body
        })
        return { results }
      }
    )
}
