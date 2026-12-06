import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { JobQueue } from '../../libs/job-queue'
import type { createAuthPlugin } from '../../plugins/auth'
import { KnowledgeModel } from './model'
import {
  createKbArticle,
  createKbCollection,
  createKbSource,
  deleteKbArticle,
  getKbArticle,
  getKbEmbeddingConfig,
  listKbArticles,
  listKbCollections,
  listKbReindexJobs,
  listKbSources,
  queueKbSourceSync,
  saveKbEmbeddingConfig,
  searchKnowledgeBase,
  updateKbArticle,
  updateKbCollection,
  uploadKbPdf,
  verifyGithubWebhookAndQueueSync
} from './service'

export function createKnowledgeModule({
  dbClients,
  authPlugin,
  jobQueue,
  env,
  keyConfig
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  jobQueue: JobQueue | null
  env: AppEnv
  keyConfig?: KeyRingConfig | undefined
}) {
  const keys = keyConfig ?? { currentKeyHex: env.SUBIZA_ENCRYPTION_KEY }
  return new Elysia({ name: 'module:knowledge' })
    .use(authPlugin)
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
          collectionId: params.collectionId,
          input: body
        })
        return result.ok
          ? { collection: result.collection }
          : status(result.statusCode, { error: result.error })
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
          401: KnowledgeModel.errorResponse
        }
      },
      async ({ params, request, status }) => {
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
