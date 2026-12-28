import {
  blockContactInputSchema,
  contactDetailSchema,
  contactNoteSchema,
  contactSummarySchema,
  conversationSummarySchema,
  createContactNoteSchema,
  customAttributeDefinitionSchema,
  flexibleIdSchema,
  mergeContactsInputSchema,
  savedSegmentSchema,
  upsertContactSchema,
  upsertCustomAttributeSchema,
  upsertSavedSegmentSchema
} from '@subiza/shared'
import { z } from 'zod'

export const ContactModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  contactParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    contactId: flexibleIdSchema('contact')
  }),
  noteParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    contactId: flexibleIdSchema('contact'),
    noteId: flexibleIdSchema('contactNote')
  }),
  attributeParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    attributeId: flexibleIdSchema('customAttribute')
  }),
  segmentParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    segmentId: flexibleIdSchema('savedSegment')
  }),
  importJobParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    jobId: z.string().uuid()
  }),
  listQuery: z.object({
    search: z.string().trim().max(120).optional(),
    segmentId: z.string().optional(),
    companyId: z.string().optional(),
    blocked: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((val) => val === true || val === 'true'),
    includeAnonymous: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((val) => val === true || val === 'true'),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional()
  }),
  exportQuery: z.object({
    includeAnonymous: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((val) => val === true || val === 'true')
  }),
  listResponse: z.object({
    contacts: z.array(contactSummarySchema),
    nextCursor: z.string().nullable()
  }),
  detailResponse: z.object({
    contact: contactDetailSchema
  }),
  contactResponse: z.object({
    contact: contactSummarySchema
  }),
  createBody: upsertContactSchema,
  updateBody: upsertContactSchema.partial(),
  mergeBody: mergeContactsInputSchema,
  mergeResponse: z.object({
    mergedConversationIds: z.array(z.string()),
    contact: contactSummarySchema
  }),
  blockBody: blockContactInputSchema,
  conversationsResponse: z.object({
    conversations: z.array(conversationSummarySchema)
  }),
  notesResponse: z.object({
    notes: z.array(contactNoteSchema)
  }),
  noteResponse: z.object({
    note: contactNoteSchema
  }),
  createNoteBody: createContactNoteSchema,
  attributesResponse: z.object({
    attributes: z.array(customAttributeDefinitionSchema)
  }),
  attributeResponse: z.object({
    attribute: customAttributeDefinitionSchema
  }),
  upsertAttributeBody: upsertCustomAttributeSchema,
  segmentsResponse: z.object({
    segments: z.array(savedSegmentSchema)
  }),
  segmentResponse: z.object({
    segment: savedSegmentSchema
  }),
  upsertSegmentBody: upsertSavedSegmentSchema,
  importResponse: z.object({
    jobId: z.string(),
    status: z.string()
  }),
  importStatusResponse: z.object({
    job: z.object({
      id: z.string(),
      status: z.string(),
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
  }),
  okResponse: z.object({
    ok: z.literal(true)
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type ContactListDto = z.infer<typeof ContactModel.listResponse>
export type ContactDetailResponseDto = z.infer<typeof ContactModel.detailResponse>
