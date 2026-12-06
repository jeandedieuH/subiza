import {
  companySchema,
  contactNoteSchema,
  contactSummarySchema,
  conversationSummarySchema,
  flexibleIdSchema,
  upsertCompanySchema
} from '@subiza/shared'
import { z } from 'zod'

export const CompanyModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  companyParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    companyId: flexibleIdSchema('company')
  }),
  listQuery: z.object({
    search: z.string().trim().max(120).optional(),
    segmentId: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().optional()
  }),
  listResponse: z.object({
    companies: z.array(companySchema),
    nextCursor: z.string().nullable()
  }),
  detailResponse: z.object({
    company: companySchema,
    contacts: z.array(contactSummarySchema),
    conversations: z.array(conversationSummarySchema),
    notes: z.array(contactNoteSchema)
  }),
  companyResponse: z.object({
    company: companySchema
  }),
  createBody: upsertCompanySchema,
  updateBody: upsertCompanySchema.partial(),
  domainMatchBody: z.object({
    contactId: z.string().min(1)
  }),
  associateContactResponse: z.object({
    contact: contactSummarySchema
  }),
  okResponse: z.object({
    ok: z.literal(true)
  }),
  errorResponse: z.object({
    error: z.string()
  })
}
