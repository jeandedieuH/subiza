import { z } from 'zod'
import { httpUrlSchema } from './url'

export const KB_SOURCE_TYPE_VALUES = [
  'native_kb',
  'github',
  'pdf_upload',
  'url_crawler',
  'cli_gitops',
  'migration_import'
] as const
export const KB_VISIBILITY_VALUES = ['public', 'private'] as const
export const KB_ARTICLE_STATUS_VALUES = ['draft', 'published'] as const
export const KB_SYNC_STATUS_VALUES = ['idle', 'queued', 'syncing', 'ready', 'error'] as const
export const EMBEDDING_PROVIDER_VALUES = [
  'gateway',
  'openai',
  'openai_compatible',
  'gemini',
  'ollama'
] as const
export const EMBEDDING_DIMENSION_VALUES = [768, 1024, 1536, 3072] as const

export const kbSlugSchema = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and dashes')

export const kbCollectionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  parentId: z.string().nullable(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  visibility: z.enum(KB_VISIBILITY_VALUES),
  locale: z.string(),
  sortOrder: z.number().int(),
  articleCount: z.number().int().nonnegative().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const createKbCollectionInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: kbSlugSchema.optional(),
  description: z.string().trim().max(500).optional(),
  parentId: z.string().nullable().optional(),
  visibility: z.enum(KB_VISIBILITY_VALUES).default('public'),
  locale: z.string().trim().min(2).max(20).default('en'),
  sortOrder: z.number().int().min(0).max(100_000).default(0)
})

export const updateKbCollectionInputSchema = createKbCollectionInputSchema.partial()

export const kbArticleSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  collectionId: z.string(),
  sourceId: z.string().nullable(),
  slug: z.string(),
  title: z.string(),
  status: z.enum(KB_ARTICLE_STATUS_VALUES),
  locale: z.string(),
  gitSourcePath: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const kbArticleDetailSchema = kbArticleSummarySchema.extend({
  contentMarkdown: z.string(),
  compiledHtmlCache: z.string().nullable(),
  contentHash: z.string()
})

export const createKbArticleInputSchema = z.object({
  collectionId: z.string(),
  title: z.string().trim().min(2).max(240),
  slug: kbSlugSchema.optional(),
  contentMarkdown: z.string().trim().min(1).max(500_000),
  status: z.enum(KB_ARTICLE_STATUS_VALUES).default('draft'),
  locale: z.string().trim().min(2).max(20).default('en')
})

export const updateKbArticleInputSchema = createKbArticleInputSchema
  .omit({ collectionId: true })
  .partial()
  .extend({ collectionId: z.string().optional() })

export const githubKbSourceConfigSchema = z.object({
  type: z.literal('github'),
  owner: z.string().trim().min(1).max(120),
  repo: z.string().trim().min(1).max(120),
  branch: z.string().trim().min(1).max(160).default('main'),
  docsPath: z.string().trim().max(240).default(''),
  token: z.string().min(1).optional(),
  webhookSecret: z.string().min(8).optional()
})

export const urlCrawlerKbSourceConfigSchema = z.object({
  type: z.literal('url_crawler'),
  startUrl: httpUrlSchema,
  includePathPrefix: z.string().trim().max(240).optional(),
  maxPages: z.number().int().min(1).max(250).default(50),
  maxDepth: z.number().int().min(0).max(6).default(2)
})

export const nativeKbSourceConfigSchema = z.object({
  type: z.literal('native_kb')
})

export const pdfUploadKbSourceConfigSchema = z.object({
  type: z.literal('pdf_upload'),
  filename: z.string().trim().min(1).max(240).optional()
})

export const cliGitopsKbSourceConfigSchema = z.object({
  type: z.literal('cli_gitops')
})

export const migrationImportKbSourceConfigSchema = z.object({
  type: z.literal('migration_import'),
  provider: z.enum(['intercom', 'chatwoot']).optional()
})

export const kbSourceConfigInputSchema = z.discriminatedUnion('type', [
  nativeKbSourceConfigSchema,
  githubKbSourceConfigSchema,
  urlCrawlerKbSourceConfigSchema,
  pdfUploadKbSourceConfigSchema,
  cliGitopsKbSourceConfigSchema,
  migrationImportKbSourceConfigSchema
])

export const kbSourceSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  type: z.enum(KB_SOURCE_TYPE_VALUES),
  name: z.string(),
  syncStatus: z.enum(KB_SYNC_STATUS_VALUES),
  lastSyncedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  config: z.record(z.string(), z.unknown())
})

export const createKbSourceInputSchema = z.object({
  name: z.string().trim().min(2).max(160),
  config: kbSourceConfigInputSchema
})

export const embeddingConfigSchema = z.object({
  provider: z.enum(EMBEDDING_PROVIDER_VALUES),
  model: z.string().trim().min(1).max(160),
  dimensions: z.union([z.literal(768), z.literal(1024), z.literal(1536), z.literal(3072)]),
  apiKey: z.string().min(1).optional(),
  baseUrl: httpUrlSchema.optional()
})

export const publicEmbeddingConfigSchema = embeddingConfigSchema.omit({ apiKey: true }).extend({
  hasApiKey: z.boolean()
})

export const kbSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(500),
  limit: z.number().int().min(1).max(20).default(8),
  includePrivate: z.boolean().default(true)
})

export const kbSearchResultSchema = z.object({
  chunkId: z.string(),
  articleId: z.string(),
  collectionId: z.string(),
  articleTitle: z.string(),
  articleSlug: z.string(),
  collectionSlug: z.string(),
  headingPath: z.string().nullable(),
  excerpt: z.string(),
  score: z.number(),
  semanticRank: z.number().nullable(),
  lexicalRank: z.number().nullable()
})

export const kbReindexJobSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  targetModelId: z.string(),
  targetDimensions: z.number().int(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  totalChunks: z.number().int().nonnegative(),
  processedChunks: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable()
})

export type KbCollectionDto = z.infer<typeof kbCollectionSchema>
export type CreateKbCollectionInput = z.infer<typeof createKbCollectionInputSchema>
export type UpdateKbCollectionInput = z.infer<typeof updateKbCollectionInputSchema>
export type KbArticleSummaryDto = z.infer<typeof kbArticleSummarySchema>
export type KbArticleDetailDto = z.infer<typeof kbArticleDetailSchema>
export type CreateKbArticleInput = z.infer<typeof createKbArticleInputSchema>
export type UpdateKbArticleInput = z.infer<typeof updateKbArticleInputSchema>
export type KbSourceConfigInput = z.infer<typeof kbSourceConfigInputSchema>
export type GithubKbSourceConfig = z.infer<typeof githubKbSourceConfigSchema>
export type UrlCrawlerKbSourceConfig = z.infer<typeof urlCrawlerKbSourceConfigSchema>
export type KbSourceDto = z.infer<typeof kbSourceSchema>
export type CreateKbSourceInput = z.infer<typeof createKbSourceInputSchema>
export type EmbeddingConfig = z.infer<typeof embeddingConfigSchema>
export type PublicEmbeddingConfig = z.infer<typeof publicEmbeddingConfigSchema>
export type KbSearchInput = z.infer<typeof kbSearchInputSchema>
export type KbSearchResultDto = z.infer<typeof kbSearchResultSchema>
export type KbReindexJobDto = z.infer<typeof kbReindexJobSchema>
