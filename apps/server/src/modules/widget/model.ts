import {
  flexibleIdSchema,
  widgetAttachmentResponseSchema,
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
