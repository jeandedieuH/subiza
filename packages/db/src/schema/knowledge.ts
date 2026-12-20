import { generateUuidV7 } from '@subiza/shared'
import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { workspaces } from './tenancy'

/**
 * pgvector's dimensionless halfvec type. Dimensions live in the dimensions column
 * so multiple BYOK embedding models can coexist during zero-downtime re-indexing.
 */
const dimensionlessHalfvec = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'halfvec'
  },
  toDriver(value) {
    return `[${value.join(',')}]`
  },
  fromDriver(value) {
    if (Array.isArray(value)) return value.map(Number)
    return value
      .slice(1, -1)
      .split(',')
      .filter(Boolean)
      .map((part) => Number.parseFloat(part))
  }
})

export const kbSources = pgTable(
  'kb_sources',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    name: text('name').notNull(),
    configEncrypted: text('config_encrypted').notNull(),
    syncStatus: text('sync_status').notNull().default('idle'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('kb_sources_workspace_type_idx').on(table.workspaceId, table.type),
    index('kb_sources_workspace_status_idx').on(table.workspaceId, table.syncStatus)
  ]
)

export const kbPortals = pgTable(
  'kb_portals',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    customDomain: text('custom_domain'),
    logoUrl: text('logo_url'),
    faviconUrl: text('favicon_url'),
    brandColor: text('brand_color'),
    defaultLocale: text('default_locale').notNull().default('en'),
    supportedLocalesText: text('supported_locales_text').array().notNull().default(['en']),
    draftLocalesText: text('draft_locales_text').array().notNull().default([]),
    noindex: boolean('noindex').notNull().default(false),
    visibility: text('visibility').notNull().default('public'),
    allowedEmailDomainsText: text('allowed_email_domains_text').array().notNull().default([]),
    allowKnownContacts: boolean('allow_known_contacts').notNull().default(true),
    sslStatus: text('ssl_status').notNull().default('none'),
    dnsVerifiedAt: timestamp('dns_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_portals_workspace_slug_uidx').on(table.workspaceId, table.slug),
    uniqueIndex('kb_portals_custom_domain_uidx').on(table.customDomain),
    index('kb_portals_workspace_idx').on(table.workspaceId)
  ]
)

export const kbPortalAuthTokens = pgTable(
  'kb_portal_auth_tokens',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => kbPortals.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull(),
    nextPath: text('next_path'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_portal_auth_tokens_hash_uidx').on(table.tokenHash),
    index('kb_portal_auth_tokens_workspace_idx').on(table.workspaceId, table.expiresAt)
  ]
)

export const kbPortalSessions = pgTable(
  'kb_portal_sessions',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => kbPortals.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    sessionTokenHash: text('session_token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_portal_sessions_hash_uidx').on(table.sessionTokenHash),
    index('kb_portal_sessions_workspace_idx').on(table.workspaceId, table.expiresAt)
  ]
)

export const kbCollections = pgTable(
  'kb_collections',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => kbPortals.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    visibility: text('visibility').notNull().default('public'),
    iconName: text('icon_name'),
    locale: text('locale').notNull().default('en'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_collections_workspace_slug_uidx').on(table.workspaceId, table.slug),
    index('kb_collections_workspace_parent_sort_idx').on(
      table.workspaceId,
      table.parentId,
      table.sortOrder
    )
  ]
)

export const kbArticles = pgTable(
  'kb_articles',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => kbPortals.id, { onDelete: 'cascade' }),
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => kbCollections.id, { onDelete: 'cascade' }),
    sourceId: uuid('source_id').references(() => kbSources.id, { onDelete: 'set null' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    compiledHtmlCache: text('compiled_html_cache'),
    contentHash: text('content_hash').notNull(),
    status: text('status').notNull().default('draft'),
    locale: text('locale').notNull().default('en'),
    translationGroupId: uuid('translation_group_id'),
    noindex: boolean('noindex').notNull().default(false),
    viewCount: integer('view_count').notNull().default(0),
    helpfulCount: integer('helpful_count').notNull().default(0),
    unhelpfulCount: integer('unhelpful_count').notNull().default(0),
    gitSourcePath: text('git_source_path'),
    sourceUrl: text('source_url'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_articles_workspace_collection_slug_uidx').on(
      table.workspaceId,
      table.collectionId,
      table.slug
    ),
    index('kb_articles_workspace_status_updated_idx').on(
      table.workspaceId,
      table.status,
      table.updatedAt
    ),
    index('kb_articles_workspace_source_idx').on(table.workspaceId, table.sourceId),
    uniqueIndex('kb_articles_workspace_git_path_uidx').on(
      table.workspaceId,
      table.sourceId,
      table.gitSourcePath
    )
  ]
)

export const kbArticleFeedback = pgTable(
  'kb_article_feedback',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    articleId: uuid('article_id')
      .notNull()
      .references(() => kbArticles.id, { onDelete: 'cascade' }),
    helpful: boolean('helpful').notNull(),
    comment: text('comment'),
    visitorHash: text('visitor_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    index('kb_article_feedback_workspace_article_idx').on(table.workspaceId, table.articleId),
    index('kb_article_feedback_workspace_created_idx').on(table.workspaceId, table.createdAt)
  ]
)

export const kbMediaAssets = pgTable(
  'kb_media_assets',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => kbPortals.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    altText: text('alt_text'),
    uploadedByUserId: uuid('uploaded_by_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_media_assets_storage_key_uidx').on(table.storageKey),
    index('kb_media_assets_workspace_created_idx').on(table.workspaceId, table.createdAt),
    index('kb_media_assets_workspace_portal_idx').on(table.workspaceId, table.portalId)
  ]
)

export const kbChunks = pgTable(
  'kb_chunks',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    articleId: uuid('article_id')
      .notNull()
      .references(() => kbArticles.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    headingPath: text('heading_path'),
    contentText: text('content_text').notNull(),
    tokenCount: integer('token_count').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_chunks_workspace_article_index_uidx').on(
      table.workspaceId,
      table.articleId,
      table.chunkIndex
    ),
    index('kb_chunks_workspace_article_idx').on(table.workspaceId, table.articleId)
  ]
)

export const kbChunkEmbeddings = pgTable(
  'kb_chunk_embeddings',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    chunkId: uuid('chunk_id')
      .notNull()
      .references(() => kbChunks.id, { onDelete: 'cascade' }),
    modelId: text('model_id').notNull(),
    dimensions: integer('dimensions').notNull(),
    embedding: dimensionlessHalfvec('embedding').notNull(),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('kb_chunk_embeddings_workspace_chunk_model_uidx').on(
      table.workspaceId,
      table.chunkId,
      table.modelId
    ),
    index('kb_chunk_embeddings_workspace_model_active_idx').on(
      table.workspaceId,
      table.modelId,
      table.isActive
    )
  ]
)

export interface KbReindexJobMetadata {
  failure?: string | undefined
  batchSize?: number | undefined
  [key: string]: unknown
}

export const kbReindexJobs = pgTable(
  'kb_reindex_jobs',
  {
    id: uuid('id').primaryKey().$defaultFn(generateUuidV7),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    targetModelId: text('target_model_id').notNull(),
    targetDimensions: integer('target_dimensions').notNull(),
    targetConfigEncrypted: text('target_config_encrypted').notNull(),
    status: text('status').notNull().default('queued'),
    totalChunks: integer('total_chunks').notNull().default(0),
    processedChunks: integer('processed_chunks').notNull().default(0),
    metadataJson: jsonb('metadata_json').$type<KbReindexJobMetadata>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true })
  },
  (table) => [
    index('kb_reindex_jobs_workspace_status_idx').on(table.workspaceId, table.status),
    index('kb_reindex_jobs_workspace_created_idx').on(table.workspaceId, table.createdAt)
  ]
)
