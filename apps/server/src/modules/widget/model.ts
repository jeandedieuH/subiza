import {
  flexibleIdSchema,
  widgetAttachmentResponseSchema,
  widgetConfigResponseSchema,
  widgetInitInputSchema,
  widgetInitResponseSchema,
  widgetMessageSchema,
  widgetSendMessageInputSchema,
  widgetSendMessageResponseSchema
} from '@subiza/shared'
import { z } from 'zod'

export const WidgetModel = {
  initBody: widgetInitInputSchema,
  initResponse: widgetInitResponseSchema,
  configQuery: z.object({
    workspaceId: z.string().trim().min(1).max(120),
    locale: z.string().trim().min(2).max(16).optional()
  }),
  configResponse: widgetConfigResponseSchema,
  sendMessageBody: widgetSendMessageInputSchema,
  sendMessageResponse: widgetSendMessageResponseSchema,
  conversationParams: z.object({
    conversationId: flexibleIdSchema('conversation')
  }),
  messagesResponse: z.object({
    messages: z.array(widgetMessageSchema)
  }),
  attachmentResponse: widgetAttachmentResponseSchema,
  errorResponse: z.object({
    error: z.string()
  })
}

export type WidgetInitBody = z.infer<typeof WidgetModel.initBody>
export type WidgetSendMessageBody = z.infer<typeof WidgetModel.sendMessageBody>
