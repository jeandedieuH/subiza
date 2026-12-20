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
export const KB_ARTICLE_STATUS_VALUES = ['draft', 'published', 'archived'] as const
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

const localeTagSchema = z.string().trim().min(2).max(20)

const customDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(253)
  .regex(
    /^(?!-)(?:[a-z0-9-]{1,63}\.)+[a-z]{2,63}$/,
    'Enter a valid domain hostname (e.g. help.acme.com)'
  )

export const kbPortalSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  slug: z.string(),
  name: z.string(),
  customDomain: z.string().nullable(),
  logoUrl: z.string().nullable(),
  faviconUrl: z.string().nullable(),
  brandColor: z.string().nullable(),
  defaultLocale: z.string(),
  supportedLocales: z.array(z.string()),
  draftLocales: z.array(z.string()),
  noindex: z.boolean(),
  visibility: z.enum(KB_VISIBILITY_VALUES).default('public'),
  allowedEmailDomains: z.array(z.string()).default([]),
  allowKnownContacts: z.boolean().default(true),
  sslStatus: z.enum(['none', 'pending', 'verified', 'active', 'error']),
  dnsVerifiedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const kbMediaAssetSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  portalId: z.string().nullable(),
  filename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  altText: z.string().nullable(),
  url: z.string(),
  createdAt: z.string()
})

export const createKbPortalInputSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: kbSlugSchema.optional(),
  customDomain: customDomainSchema.nullable().optional(),
  logoUrl: httpUrlSchema.nullable().optional(),
  faviconUrl: httpUrlSchema.nullable().optional(),
  brandColor: z.string().trim().max(32).nullable().optional(),
  defaultLocale: localeTagSchema.default('en'),
  supportedLocales: z.array(localeTagSchema).min(1).max(32).default(['en']),
  draftLocales: z.array(localeTagSchema).max(32).default([]),
  noindex: z.boolean().default(false),
  visibility: z.enum(KB_VISIBILITY_VALUES).default('public'),
  allowedEmailDomains: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a valid email domain (e.g. acme.com)')
    )
    .max(50)
    .default([]),
  allowKnownContacts: z.boolean().default(true)
})

export const updateKbPortalInputSchema = createKbPortalInputSchema.partial()

export const kbCollectionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  portalId: z.string().nullable(),
  parentId: z.string().nullable(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  visibility: z.enum(KB_VISIBILITY_VALUES),
  iconName: z.string().nullable(),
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
  portalId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  iconName: z.string().trim().max(80).nullable().optional(),
  visibility: z.enum(KB_VISIBILITY_VALUES).default('public'),
  locale: z.string().trim().min(2).max(20).default('en'),
  sortOrder: z.number().int().min(0).max(100_000).default(0)
})

export const updateKbCollectionInputSchema = createKbCollectionInputSchema.partial()

export const kbArticleSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  collectionId: z.string(),
  portalId: z.string().nullable(),
  sourceId: z.string().nullable(),
  slug: z.string(),
  title: z.string(),
  status: z.enum(KB_ARTICLE_STATUS_VALUES),
  locale: z.string(),
  translationGroupId: z.string().nullable(),
  noindex: z.boolean(),
  viewCount: z.number().int().nonnegative(),
  helpfulCount: z.number().int().nonnegative(),
  unhelpfulCount: z.number().int().nonnegative(),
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
  portalId: z.string().nullable().optional(),
  title: z.string().trim().min(2).max(240),
  slug: kbSlugSchema.optional(),
  contentMarkdown: z.string().trim().min(1).max(500_000),
  status: z.enum(KB_ARTICLE_STATUS_VALUES).default('draft'),
  locale: z.string().trim().min(2).max(20).default('en'),
  translationGroupId: z.string().nullable().optional(),
  noindex: z.boolean().default(false)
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
  includePrivate: z.boolean().default(true),
  portalId: z.string().nullable().optional(),
  locale: z.string().trim().min(2).max(20).optional()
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

export const kbArticleFeedbackInputSchema = z.object({
  helpful: z.boolean(),
  comment: z.string().trim().max(1000).optional(),
  visitorHash: z.string().trim().min(8).max(128).optional()
})

export const bulkKbArticlesInputSchema = z.object({
  articleIds: z.array(z.string()).min(1).max(200),
  action: z.enum(['publish', 'archive', 'delete'])
})

export const translateKbArticleInputSchema = z.object({
  targetLocale: z.string().trim().min(2).max(20),
  publish: z.boolean().default(false)
})

export type KbMediaAssetDto = z.infer<typeof kbMediaAssetSchema>
export type KbPortalDto = z.infer<typeof kbPortalSchema>
export type CreateKbPortalInput = z.infer<typeof createKbPortalInputSchema>
export type UpdateKbPortalInput = z.infer<typeof updateKbPortalInputSchema>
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

export type KbArticleFeedbackInput = z.infer<typeof kbArticleFeedbackInputSchema>
export type BulkKbArticlesInput = z.infer<typeof bulkKbArticlesInputSchema>
export type TranslateKbArticleInput = z.infer<typeof translateKbArticleInputSchema>
