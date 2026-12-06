import {
  bulkUpdateConversationsSchema,
  contactDetailSchema,
  conversationSummarySchema,
  createMessageInputSchema,
  flexibleIdSchema,
  inboxViewCountsSchema,
  listConversationsQuerySchema,
  sendTranscriptSchema,
  timelineEventSchema,
  updateConversationInputSchema
} from '@subiza/shared'
import { z } from 'zod'

export const ConversationModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  conversationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    conversationId: flexibleIdSchema('conversation')
  }),
  listQuery: listConversationsQuerySchema,
  listResponse: z.object({
    conversations: z.array(conversationSummarySchema),
    counts: inboxViewCountsSchema,
    lastSeq: z.number().int().nonnegative()
  }),
  detailResponse: z.object({
    conversation: conversationSummarySchema,
    contact: contactDetailSchema,
    events: z.array(timelineEventSchema),
    lastSeq: z.number().int().nonnegative()
  }),
  createMessageBody: createMessageInputSchema,
  createMessageResponse: z.object({
    event: timelineEventSchema,
    conversation: conversationSummarySchema
  }),
  updateBody: updateConversationInputSchema,
  updateResponse: z.object({
    conversation: conversationSummarySchema,
    events: z.array(timelineEventSchema)
  }),
  bulkUpdateBody: bulkUpdateConversationsSchema,
  bulkUpdateResponse: z.object({
    updatedCount: z.number().int().nonnegative(),
    conversations: z.array(conversationSummarySchema)
  }),
  sendTranscriptBody: sendTranscriptSchema,
  okResponse: z.object({
    ok: z.literal(true)
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type ConversationListDto = z.infer<typeof ConversationModel.listResponse>
export type ConversationDetailDto = z.infer<typeof ConversationModel.detailResponse>
export type CreateMessageBody = z.infer<typeof ConversationModel.createMessageBody>
export type CreateMessageResponseDto = z.infer<typeof ConversationModel.createMessageResponse>
export type UpdateConversationBody = z.infer<typeof ConversationModel.updateBody>
export type UpdateConversationResponseDto = z.infer<typeof ConversationModel.updateResponse>
