import { z } from 'zod'
import { KB_ARTICLE_STATUS_VALUES, KB_VISIBILITY_VALUES, kbSlugSchema } from './knowledge'
import { httpUrlSchema } from './url'

export const gitopsCollectionSchema = z.object({
  slug: kbSlugSchema,
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  visibility: z.enum(KB_VISIBILITY_VALUES).default('public'),
  locale: z.string().trim().min(2).max(20).default('en'),
  sortOrder: z.number().int().min(0).max(100_000).default(0)
})

export const gitopsDocumentSchema = z.object({
  path: z.string().trim().min(1).max(500),
  title: z.string().trim().min(2).max(240),
  slug: kbSlugSchema.optional(),
  contentMarkdown: z.string().trim().min(1).max(500_000),
  status: z.enum(KB_ARTICLE_STATUS_VALUES).default('published'),
  locale: z.string().trim().min(2).max(20).default('en'),
  sourceUrl: httpUrlSchema.optional()
})

export const docsSyncInputSchema = z.object({
  collection: gitopsCollectionSchema,
  documents: z.array(gitopsDocumentSchema).min(1).max(500)
})

export const docsSyncResultSchema = z.object({
  collectionId: z.string(),
  sourceId: z.string(),
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  documents: z.array(
    z.object({
      path: z.string(),
      articleId: z.string(),
      action: z.enum(['created', 'updated', 'unchanged'])
    })
  )
})

export const workflowSyncItemSchema = z
  .object({
    yamlSource: z.string().trim().min(1).max(200_000).optional(),
    definition: z.unknown().optional(),
    enabled: z.boolean().optional()
  })
  .refine((value) => Boolean(value.yamlSource || value.definition), {
    message: 'Provide either yamlSource or definition'
  })

export const workflowSyncInputSchema = z.object({
  workflows: z.array(workflowSyncItemSchema).min(1).max(100),
  prune: z.boolean().default(false)
})

export const workflowSyncResultSchema = z.object({
  created: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  disabled: z.number().int().nonnegative(),
  workflows: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      action: z.enum(['created', 'updated', 'unchanged'])
    })
  )
})

export type GitopsCollectionInput = z.infer<typeof gitopsCollectionSchema>
export type GitopsDocumentInput = z.infer<typeof gitopsDocumentSchema>
export type DocsSyncInput = z.infer<typeof docsSyncInputSchema>
export type DocsSyncResult = z.infer<typeof docsSyncResultSchema>
export type WorkflowSyncInput = z.infer<typeof workflowSyncInputSchema>
export type WorkflowSyncResult = z.infer<typeof workflowSyncResultSchema>
