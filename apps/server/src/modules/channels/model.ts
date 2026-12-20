import {
  createEmailConnectionInputSchema,
  EMAIL_WEBHOOK_PROVIDER_VALUES,
  emailConnectionSummarySchema,
  emailPreviewInputSchema,
  emailPreviewResponseSchema,
  flexibleIdSchema
} from '@subiza/shared'
import { z } from 'zod'

export const ChannelModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  connectionParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    connectionId: flexibleIdSchema('channelConnection')
  }),
  webhookParams: z.object({
    provider: z.enum(EMAIL_WEBHOOK_PROVIDER_VALUES),
    workspaceId: flexibleIdSchema('workspace')
  }),
  listResponse: z.object({
    connections: z.array(emailConnectionSummarySchema)
  }),
  createBody: createEmailConnectionInputSchema,
  createResponse: z.object({
    connection: emailConnectionSummarySchema
  }),
  deleteResponse: z.object({
    deleted: z.boolean()
  }),
  previewBody: emailPreviewInputSchema,
  previewResponse: emailPreviewResponseSchema,
  webhookAckResponse: z.object({
    ok: z.boolean(),
    deduplicated: z.boolean().optional(),
    suppressed: z.boolean().optional(),
    conversationId: z.string().optional()
  }),
  testResponse: z.object({
    connected: z.boolean(),
    message: z.string()
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type CreateEmailConnectionBody = z.infer<typeof ChannelModel.createBody>
export type EmailPreviewBody = z.infer<typeof ChannelModel.previewBody>
