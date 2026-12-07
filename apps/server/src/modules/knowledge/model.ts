import {
  bulkKbArticlesInputSchema,
  createKbArticleInputSchema,
  createKbCollectionInputSchema,
  createKbPortalInputSchema,
  createKbSourceInputSchema,
  embeddingConfigSchema,
  flexibleIdSchema,
  kbArticleDetailSchema,
  kbArticleSummarySchema,
  kbCollectionSchema,
  kbMediaAssetSchema,
  kbPortalSchema,
  kbReindexJobSchema,
  kbSearchInputSchema,
  kbSearchResultSchema,
  kbSourceSchema,
  publicEmbeddingConfigSchema,
  translateKbArticleInputSchema,
  updateKbArticleInputSchema,
  updateKbCollectionInputSchema,
  updateKbPortalInputSchema
} from '@subiza/shared'
import { z } from 'zod'

const errorResponse = z.object({ error: z.string() })
const workspaceParams = z.object({ workspaceId: flexibleIdSchema('workspace') })

export const KnowledgeModel = {
  workspaceParams,
  portalParams: workspaceParams.extend({ portalId: flexibleIdSchema('kbPortal') }),
  collectionParams: workspaceParams.extend({ collectionId: flexibleIdSchema('collection') }),
  articleParams: workspaceParams.extend({ articleId: flexibleIdSchema('article') }),
  publicMediaParams: z.object({ mediaId: flexibleIdSchema('kbMedia') }),
  sourceParams: workspaceParams.extend({ sourceId: flexibleIdSchema('kbSource') }),
  createPortalBody: createKbPortalInputSchema,
  updatePortalBody: updateKbPortalInputSchema,
  bulkArticlesBody: bulkKbArticlesInputSchema,
  translateArticleBody: translateKbArticleInputSchema,
  createCollectionBody: createKbCollectionInputSchema,
  updateCollectionBody: updateKbCollectionInputSchema,
  createArticleBody: createKbArticleInputSchema,
  updateArticleBody: updateKbArticleInputSchema,
  createSourceBody: createKbSourceInputSchema,
  embeddingBody: embeddingConfigSchema,
  searchBody: kbSearchInputSchema,
  uploadBody: z.object({ file: z.instanceof(File), collectionId: z.string().optional() }),
  mediaUploadBody: z.object({
    file: z.instanceof(File),
    portalId: z.string().optional(),
    altText: z.string().trim().max(240).optional()
  }),
  portalResponse: z.object({ portal: kbPortalSchema }),
  mediaResponse: z.object({ media: kbMediaAssetSchema }),
  portalsResponse: z.object({ portals: z.array(kbPortalSchema) }),
  collectionResponse: z.object({ collection: kbCollectionSchema }),
  collectionsResponse: z.object({ collections: z.array(kbCollectionSchema) }),
  articleResponse: z.object({ article: kbArticleDetailSchema }),
  articlesResponse: z.object({ articles: z.array(kbArticleSummarySchema) }),
  sourceResponse: z.object({ source: kbSourceSchema }),
  sourcesResponse: z.object({ sources: z.array(kbSourceSchema) }),
  embeddingResponse: z.object({
    embedding: publicEmbeddingConfigSchema.nullable(),
    managed: z.boolean().optional()
  }),
  searchResponse: z.object({ results: z.array(kbSearchResultSchema) }),
  reindexResponse: z.object({ job: kbReindexJobSchema }),
  reindexListResponse: z.object({ jobs: z.array(kbReindexJobSchema) }),
  bulkResponse: z.object({ affected: z.number().int() }),
  acceptedResponse: z.object({ ok: z.boolean() }),
  errorResponse
}
