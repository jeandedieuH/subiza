import { z } from 'zod'
import { WIDGET_VISIBILITY_MODES } from '../widget-visibility'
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
  phone: z.string().trim().min(1).max(40).optional(),
  locale: z.string().trim().min(2).max(16).optional(),
  attributes: z.record(z.string(), z.unknown()).optional()
})

export type WidgetInitInput = z.infer<typeof widgetInitInputSchema>

export const prechatFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(['text', 'email', 'phone', 'textarea', 'select']),
  required: z.boolean().optional(),
  placeholder: z.string().optional(),
  helpText: z.string().optional(),
  options: z.array(z.string()).optional(),
  attributeKey: z.string().optional()
})

/** Wire/read shape of the pre-chat config (lenient; input validation lives in the workspace schema). */
export const prechatConfigSchema = z.object({
  enabled: z.boolean().optional(),
  displayMode: z.enum(['always', 'offline']).optional(),
  collectName: z.boolean().optional(),
  requireName: z.boolean().optional(),
  collectEmail: z.boolean().optional(),
  title: z.string().optional(),
  introMarkdown: z.string().optional(),
  offlineTitle: z.string().optional(),
  offlineIntro: z.string().optional(),
  submitLabel: z.string().optional(),
  privacyNotice: z.string().optional(),
  privacyUrl: z.string().optional(),
  followUpEmail: z.boolean().optional(),
  fields: z.array(prechatFieldSchema).optional()
})

export const widgetPositionSchema = z.enum(['right', 'left'])

export type WidgetPosition = z.infer<typeof widgetPositionSchema>

export const widgetVisibilityModeSchema = z.enum(WIDGET_VISIBILITY_MODES)

export const widgetVisibilityPatternSchema = z
  .string()
  .trim()
  .min(1, 'Rule pattern cannot be empty')
  .max(200, 'Rule pattern must be at most 200 characters')

export const widgetVisibilitySchema = z.object({
  mode: widgetVisibilityModeSchema.default('all'),
  patterns: z
    .array(widgetVisibilityPatternSchema)
    .max(50, 'You can configure up to 50 page visibility rules')
    .default([])
})

export const widgetBrandingSchema = z.object({
  workspaceName: z.string(),
  brandColor: z.string(),
  defaultLocale: z.string(),
  logoUrl: z.string().nullable().optional(),
  hidePoweredBy: z.boolean().optional(),
  hasPublicArticles: z.boolean().optional(),
  position: widgetPositionSchema.optional(),
  prechat: prechatConfigSchema.optional()
})

export type WidgetBrandingDto = z.infer<typeof widgetBrandingSchema>

/**
 * Public, unauthenticated launcher configuration consumed by loader.js before
 * the chat bundle ever mounts, so the launcher can paint workspace branding
 * and a localized call-to-action on first load.
 */
export const widgetConfigResponseSchema = z.object({
  workspaceName: z.string(),
  brandColor: z.string(),
  defaultLocale: z.string(),
  logoUrl: z.string().nullable().optional(),
  /** Workspace-defined launcher text; null means "use the localized default". */
  launcherText: z.string().nullable(),
  /** Localized default launcher label resolved from the requested locale. */
  launcherLabel: z.string(),
  /** Corner placement of the launcher and panel ('right' or 'left'). */
  position: widgetPositionSchema,
  /** Page-level visibility rules controlling where the floating launcher is shown. */
  visibility: widgetVisibilitySchema.optional(),
  /** True when the workspace has at least one enabled proactive trigger so loader.js can warm chat.js for new visitors. */
  hasProactiveTriggers: z.boolean().optional()
})

export type WidgetConfigResponse = z.infer<typeof widgetConfigResponseSchema>

export const widgetInteractivePayloadSchema = z
  .object({
    kind: z.enum(['options', 'cards', 'articles', 'form']).optional(),
    options: z
      .array(z.object({ id: z.string(), label: z.string(), value: z.string().optional() }))
      .optional(),
    cards: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          description: z.string().optional(),
          imageUrl: z.string().optional(),
          actions: z
            .array(
              z.object({
                id: z.string(),
                label: z.string(),
                value: z.string().optional(),
                url: z.string().optional()
              })
            )
            .optional()
        })
      )
      .optional(),
    articles: z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          url: z.string(),
          excerpt: z.string().optional()
        })
      )
      .optional(),
    form: z
      .object({
        id: z.string(),
        title: z.string().optional(),
        fields: z.array(prechatFieldSchema)
      })
      .optional()
  })
  .partial()

export const widgetInteractiveSubmissionSchema = z.object({
  formId: z.string().trim().min(1).max(120),
  values: z.record(z.string(), z.unknown()),
  sourceEventId: z.string().trim().min(1).optional()
})

export type WidgetInteractiveSubmission = z.infer<typeof widgetInteractiveSubmissionSchema>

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
  interactivePayload: true,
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
  contact: z
    .object({
      name: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable()
    })
    .optional(),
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
    interactiveSubmission: widgetInteractiveSubmissionSchema.optional(),
    replyToEventId: z.string().trim().min(1).optional()
  })
  .refine(
    (val) =>
      val.bodyMarkdown.length > 0 ||
      (val.attachmentIds?.length ?? 0) > 0 ||
      Boolean(val.interactiveSubmission),
    {
      message: 'Message text or at least one attachment is required',
      path: ['bodyMarkdown']
    }
  )

export type WidgetSendMessageInput = z.infer<typeof widgetSendMessageInputSchema>

export const widgetSendMessageResponseSchema = z.object({
  conversationId: z.string(),
  message: widgetMessageSchema
})

export type WidgetSendMessageResponse = z.infer<typeof widgetSendMessageResponseSchema>

export const widgetAttachmentResponseSchema = z.object({
  attachment: attachmentSchema
})

export const widgetHelpSearchResultSchema = z.object({
  articleId: z.string(),
  title: z.string(),
  slug: z.string(),
  excerpt: z.string(),
  locale: z.string(),
  url: z.string()
})

export type WidgetHelpSearchResultDto = z.infer<typeof widgetHelpSearchResultSchema>

/** Popular articles shown in the widget before the visitor searches. */
export const widgetHelpArticleListResponseSchema = z.object({
  /** False when the workspace plan has no Help Center; the widget hides article UI. */
  enabled: z.boolean(),
  articles: z.array(widgetHelpSearchResultSchema)
})

export type WidgetHelpArticleListResponse = z.infer<typeof widgetHelpArticleListResponseSchema>

/** Full article payload for the in-widget reader. */
export const widgetHelpArticleSchema = widgetHelpSearchResultSchema.extend({
  contentMarkdown: z.string(),
  collectionTitle: z.string().nullable(),
  updatedAt: z.string()
})

export type WidgetHelpArticleDto = z.infer<typeof widgetHelpArticleSchema>

export const widgetHelpArticleFeedbackSchema = z.object({
  workspace: z.string().min(1),
  helpful: z.boolean(),
  comment: z.string().trim().max(1000).optional()
})
