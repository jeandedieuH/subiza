import { contactDetailSchema, contactSummarySchema, flexibleIdSchema } from '@subiza/shared'
import { z } from 'zod'

export const ContactModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  contactParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    contactId: flexibleIdSchema('contact')
  }),
  listQuery: z.object({
    search: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50)
  }),
  listResponse: z.object({
    contacts: z.array(contactSummarySchema)
  }),
  detailResponse: z.object({
    contact: contactDetailSchema
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type ContactListDto = z.infer<typeof ContactModel.listResponse>
export type ContactDetailResponseDto = z.infer<typeof ContactModel.detailResponse>
