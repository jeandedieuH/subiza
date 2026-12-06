import { z } from 'zod'
import { httpUrlSchema } from './url'

export const MIGRATION_PROVIDER_VALUES = ['intercom', 'chatwoot'] as const
export const MIGRATION_SOURCE_TYPE_VALUES = ['json', 'api'] as const
export const MIGRATION_IMPORT_STATUS_VALUES = ['queued', 'running', 'completed', 'failed'] as const

export const migrationApiConfigSchema = z.object({
  baseUrl: httpUrlSchema.optional(),
  accessToken: z.string().min(1),
  accountId: z.string().trim().min(1).optional(),
  since: z.string().datetime().optional(),
  maxPages: z.number().int().min(1).max(500).default(100)
})

export const createMigrationImportInputSchema = z
  .object({
    provider: z.enum(MIGRATION_PROVIDER_VALUES),
    sourceType: z.enum(MIGRATION_SOURCE_TYPE_VALUES),
    payload: z.unknown().optional(),
    api: migrationApiConfigSchema.optional()
  })
  .superRefine((value, ctx) => {
    if (value.sourceType === 'json' && value.payload === undefined) {
      ctx.addIssue({ code: 'custom', path: ['payload'], message: 'JSON imports require payload' })
    }
    if (value.sourceType === 'api' && !value.api) {
      ctx.addIssue({ code: 'custom', path: ['api'], message: 'API imports require credentials' })
    }
    if (value.sourceType === 'api' && value.provider === 'chatwoot' && !value.api?.accountId) {
      ctx.addIssue({
        code: 'custom',
        path: ['api', 'accountId'],
        message: 'Chatwoot API imports require accountId'
      })
    }
  })

export const migrationImportStatsSchema = z.object({
  contacts: z.number().int().nonnegative().default(0),
  conversations: z.number().int().nonnegative().default(0),
  messages: z.number().int().nonnegative().default(0),
  kbArticles: z.number().int().nonnegative().default(0),
  skipped: z.number().int().nonnegative().default(0)
})

export const migrationImportSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  provider: z.enum(MIGRATION_PROVIDER_VALUES),
  sourceType: z.enum(MIGRATION_SOURCE_TYPE_VALUES),
  status: z.enum(MIGRATION_IMPORT_STATUS_VALUES),
  stats: migrationImportStatsSchema,
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable()
})

export type MigrationProvider = (typeof MIGRATION_PROVIDER_VALUES)[number]
export type MigrationImportStatus = (typeof MIGRATION_IMPORT_STATUS_VALUES)[number]
export type MigrationApiConfig = z.infer<typeof migrationApiConfigSchema>
export type CreateMigrationImportInput = z.infer<typeof createMigrationImportInputSchema>
export type MigrationImportStats = z.infer<typeof migrationImportStatsSchema>
export type MigrationImportDto = z.infer<typeof migrationImportSchema>
