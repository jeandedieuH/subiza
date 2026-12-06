import { z } from 'zod'
import {
  CONTACT_NOTE_SOURCE_VALUES,
  CUSTOM_ATTRIBUTE_DATA_TYPE_VALUES,
  CUSTOM_ATTRIBUTE_SCOPE_VALUES,
  SAVED_SEGMENT_SCOPE_VALUES,
  SEGMENT_FILTER_OPERATOR_VALUES
} from '../constants'

/* ---------------------------------- Companies ---------------------------------- */

export const companySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  domain: z.string().nullable(),
  description: z.string().nullable(),
  logoUrl: z.string().nullable(),
  attributes: z.record(z.string(), z.unknown()),
  contactCount: z.number().int().nonnegative().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type CompanyDto = z.infer<typeof companySchema>

export const upsertCompanySchema = z.object({
  name: z.string().trim().min(1).max(200),
  domain: z
    .string()
    .trim()
    .max(255)
    .regex(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i, 'Domain must look like example.com')
    .nullable()
    .optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  logoUrl: z.string().trim().url().max(2048).nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).optional()
})

export type UpsertCompanyInput = z.infer<typeof upsertCompanySchema>

/* ---------------------------------- Contacts ---------------------------------- */

export const upsertContactSchema = z.object({
  name: z.string().trim().min(1).max(200).nullable().optional(),
  primaryEmail: z.string().trim().email().max(320).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  locale: z.string().trim().max(20).optional(),
  timezone: z.string().trim().max(64).nullable().optional(),
  avatarUrl: z.string().trim().url().max(2048).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  socialProfiles: z.record(z.string(), z.string().max(512)).optional(),
  companyId: z.string().nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).optional()
})

export type UpsertContactInput = z.infer<typeof upsertContactSchema>

export const mergeContactsInputSchema = z.object({
  sourceContactId: z.string().min(1),
  targetContactId: z.string().min(1)
})

export type MergeContactsInputDto = z.infer<typeof mergeContactsInputSchema>

export const blockContactInputSchema = z.object({
  reason: z.string().trim().max(500).optional()
})

export type BlockContactInput = z.infer<typeof blockContactInputSchema>

/* --------------------------------- Contact notes --------------------------------- */

export const contactNoteSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  contactId: z.string(),
  authorUserId: z.string().nullable(),
  authorName: z.string().nullable(),
  source: z.enum(CONTACT_NOTE_SOURCE_VALUES),
  bodyMarkdown: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type ContactNoteDto = z.infer<typeof contactNoteSchema>

export const createContactNoteSchema = z.object({
  bodyMarkdown: z.string().trim().min(1).max(10_000)
})

export type CreateContactNoteInput = z.infer<typeof createContactNoteSchema>

/* ------------------------------ Custom attributes ------------------------------ */

export const customAttributeDefinitionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  scope: z.enum(CUSTOM_ATTRIBUTE_SCOPE_VALUES),
  key: z.string(),
  displayName: z.string(),
  dataType: z.enum(CUSTOM_ATTRIBUTE_DATA_TYPE_VALUES),
  options: z.array(z.string()),
  description: z.string().nullable(),
  required: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type CustomAttributeDefinitionDto = z.infer<typeof customAttributeDefinitionSchema>

const attributeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'Key must be snake_case (lowercase letters, digits, underscores)')

export const upsertCustomAttributeSchema = z.object({
  scope: z.enum(CUSTOM_ATTRIBUTE_SCOPE_VALUES),
  key: attributeKeySchema,
  displayName: z.string().trim().min(1).max(120),
  dataType: z.enum(CUSTOM_ATTRIBUTE_DATA_TYPE_VALUES),
  options: z.array(z.string().trim().min(1).max(120)).max(200).default([]),
  description: z.string().trim().max(500).nullable().optional(),
  required: z.boolean().default(false)
})

export type UpsertCustomAttributeInput = z.infer<typeof upsertCustomAttributeSchema>

/* -------------------------------- Saved segments -------------------------------- */

/**
 * Segment filter AST: a flat list of predicates ANDed together.
 * `field` is either a standard column name (validated server-side per scope) or
 * `attributes.<key>` / `attributes_json.<key>` for jsonb custom-attribute access.
 */
export const segmentFilterSchema = z.object({
  field: z.string().trim().min(1).max(120),
  operator: z.enum(SEGMENT_FILTER_OPERATOR_VALUES),
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .nullable()
    .optional()
})

export type SegmentFilter = z.infer<typeof segmentFilterSchema>

export const segmentFiltersSchema = z.object({
  filters: z.array(segmentFilterSchema).max(30).default([])
})

export type SegmentFiltersDto = z.infer<typeof segmentFiltersSchema>

export const savedSegmentSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  scope: z.enum(SAVED_SEGMENT_SCOPE_VALUES),
  filters: segmentFiltersSchema,
  createdByUserId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type SavedSegmentDto = z.infer<typeof savedSegmentSchema>

export const upsertSavedSegmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  scope: z.enum(SAVED_SEGMENT_SCOPE_VALUES),
  filters: segmentFiltersSchema
})

export type UpsertSavedSegmentInput = z.infer<typeof upsertSavedSegmentSchema>

/* --------------------------------- CSV import ---------------------------------- */

export const csvColumnMappingSchema = z.object({
  name: z.string().trim().max(120).nullable().optional(),
  email: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(120).nullable().optional(),
  externalId: z.string().trim().max(120).nullable().optional(),
  companyName: z.string().trim().max(120).nullable().optional(),
  companyDomain: z.string().trim().max(120).nullable().optional(),
  locale: z.string().trim().max(120).nullable().optional(),
  timezone: z.string().trim().max(120).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  attributes: z.record(z.string(), z.string()).optional()
})

export type CsvColumnMapping = z.infer<typeof csvColumnMappingSchema>

export const contactImportJobSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  status: z.enum(['pending', 'processing', 'completed', 'failed']),
  totalRows: z.number().int().nonnegative(),
  processedRows: z.number().int().nonnegative(),
  createdCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  errors: z.array(z.object({ row: z.number(), message: z.string() })),
  createdAt: z.string(),
  completedAt: z.string().nullable()
})

export type ContactImportJobDto = z.infer<typeof contactImportJobSchema>
