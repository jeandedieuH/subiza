import {
  createKbArticleInputSchema,
  createKbCollectionInputSchema,
  createKbSourceInputSchema,
  embeddingConfigSchema,
  flexibleIdSchema,
  kbArticleDetailSchema,
  kbArticleSummarySchema,
  kbCollectionSchema,
  kbReindexJobSchema,
  kbSearchInputSchema,
  kbSearchResultSchema,
  kbSourceSchema,
  publicEmbeddingConfigSchema,
  updateKbArticleInputSchema,
  updateKbCollectionInputSchema
} from '@subiza/shared'
import { z } from 'zod'

const errorResponse = z.object({ error: z.string() })
const workspaceParams = z.object({ workspaceId: flexibleIdSchema('workspace') })

export const KnowledgeModel = {
  workspaceParams,
  collectionParams: workspaceParams.extend({ collectionId: flexibleIdSchema('collection') }),
  articleParams: workspaceParams.extend({ articleId: flexibleIdSchema('article') }),
  sourceParams: workspaceParams.extend({ sourceId: flexibleIdSchema('kbSource') }),
  createCollectionBody: createKbCollectionInputSchema,
  updateCollectionBody: updateKbCollectionInputSchema,
  createArticleBody: createKbArticleInputSchema,
  updateArticleBody: updateKbArticleInputSchema,
  createSourceBody: createKbSourceInputSchema,
  embeddingBody: embeddingConfigSchema,
  searchBody: kbSearchInputSchema,
  uploadBody: z.object({ file: z.instanceof(File), collectionId: z.string().optional() }),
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
  acceptedResponse: z.object({ ok: z.boolean() }),
  errorResponse
}
