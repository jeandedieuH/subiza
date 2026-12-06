import { z } from 'zod'
import { attachmentSchema, timelineEventSchema } from './conversation'

export const widgetInitInputSchema = z.object({
  workspaceId: z.string().min(1),
  anonymousToken: z.string().min(8).max(128).optional(),
  userId: z.string().trim().min(1).max(160).optional(),
  userHash: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().email().optional(),
  locale: z.string().trim().min(2).max(16).optional(),
  attributes: z.record(z.string(), z.unknown()).optional()
})

export type WidgetInitInput = z.infer<typeof widgetInitInputSchema>

export const widgetBrandingSchema = z.object({
  workspaceName: z.string(),
  brandColor: z.string(),
  defaultLocale: z.string()
})

export type WidgetBrandingDto = z.infer<typeof widgetBrandingSchema>

export const widgetMessageSchema = timelineEventSchema.pick({
  id: true,
  conversationId: true,
  seqNum: true,
  actorType: true,
  actorName: true,
  eventType: true,
  bodyMarkdown: true,
  attachments: true,
  replyToEventId: true,
  deliveryStatus: true,
  deliveredAt: true,
  readAt: true,
  createdAt: true
})

export type WidgetMessageDto = z.infer<typeof widgetMessageSchema>

export const widgetInitResponseSchema = z.object({
  sessionToken: z.string(),
  anonymousToken: z.string(),
  contactId: z.string(),
  merged: z.boolean(),
  conversationId: z.string().nullable(),
  csatUrl: z.string().nullable().optional(),
  supportOnline: z.boolean().optional(),
  lastSeq: z.number().int().nonnegative(),
  branding: widgetBrandingSchema,
  messages: z.array(widgetMessageSchema)
})

export type WidgetInitResponse = z.infer<typeof widgetInitResponseSchema>

export const widgetSendMessageInputSchema = z
  .object({
    conversationId: z.string().optional(),
    subject: z.string().trim().max(200).optional(),
    bodyMarkdown: z.string().trim().max(10_000).default(''),
    attachmentIds: z.array(z.string()).max(5).optional(),
    replyToEventId: z.string().trim().min(1).optional()
  })
  .refine((val) => val.bodyMarkdown.length > 0 || (val.attachmentIds?.length ?? 0) > 0, {
    message: 'Message text or at least one attachment is required',
    path: ['bodyMarkdown']
  })

export type WidgetSendMessageInput = z.infer<typeof widgetSendMessageInputSchema>

export const widgetSendMessageResponseSchema = z.object({
  conversationId: z.string(),
  message: widgetMessageSchema
})

export type WidgetSendMessageResponse = z.infer<typeof widgetSendMessageResponseSchema>

export const widgetAttachmentResponseSchema = z.object({
  attachment: attachmentSchema
})
