/**
 * Public wire types for the Subiza end-user client API.
 *
 * These mirror the server-side canonical shapes in `packages/shared/src/schemas`
 * on purpose: they are hand-written for ergonomic consumption (no zod dependency,
 * no workspace-internal imports) and are verified against the real server by the
 * contract tests in `apps/server/src/__tests__`.
 */

export interface SubizaAttachment {
  id: string
  filename: string
  mimeType: string
  sizeBytes: number
  url: string
}

export type SubizaActorType = 'contact' | 'agent' | 'ai_agent' | 'system'

export type SubizaDeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed'

/**
 * A single timeline message as exposed to end users. Matches the server's
 * `WidgetMessageDto`: the same shape is returned by REST init/list/send and
 * inside realtime `timeline.event.created` / `sync.batch` frames.
 */
export interface SubizaMessage {
  id: string
  conversationId: string
  seqNum: number
  actorType: SubizaActorType
  actorName: string | null
  eventType: string
  bodyMarkdown: string
  attachments: SubizaAttachment[]
  replyToEventId?: string | null
  deliveryStatus?: SubizaDeliveryStatus | null
  deliveredAt?: string | null
  readAt?: string | null
  interactivePayload?: Record<string, unknown>
  createdAt: string
}

export interface SubizaBranding {
  workspaceName: string
  brandColor: string
  defaultLocale: string
  logoUrl?: string | null
  hidePoweredBy?: boolean
  hasPublicArticles?: boolean
  prechat?: {
    enabled?: boolean
    displayMode?: 'always' | 'offline'
    collectName?: boolean
    requireName?: boolean
    collectEmail?: boolean
    title?: string
    introMarkdown?: string
    offlineTitle?: string
    offlineIntro?: string
    submitLabel?: string
    privacyNotice?: string
    privacyUrl?: string
    followUpEmail?: boolean
    fields?: Array<{
      key: string
      label: string
      type: 'text' | 'email' | 'phone' | 'textarea' | 'select'
      required?: boolean
      placeholder?: string
      helpText?: string
      options?: string[]
      attributeKey?: string
    }>
  }
}

/** Identity attributes for HMAC-identified or anonymous visitors (Mode A). */
export interface SubizaIdentity {
  userId?: string
  userHash?: string
  name?: string
  email?: string
  locale?: string
  attributes?: Record<string, unknown>
}

/** Result of a successful session connect in self-service mode. */
export interface SubizaSessionInfo {
  contactId: string
  conversationId: string | null
  merged: boolean
  csatUrl?: string | null
  supportOnline: boolean
  lastSeq: number
  branding: SubizaBranding
  messages: SubizaMessage[]
}

export interface SubizaConversationSummary {
  id: string
  channel: string
  status: string
  priority: string
  subject: string | null
  lastEventAt: string | null
  lastEventPreview: string | null
  createdAt: string
  updatedAt: string
}

export interface SubizaSendMessageInput {
  conversationId?: string
  subject?: string
  bodyMarkdown: string
  attachmentIds?: string[]
  replyToEventId?: string
  interactiveSubmission?: {
    formId: string
    values: Record<string, unknown>
    sourceEventId?: string
  }
}

export interface SubizaSendMessageResult {
  conversationId: string
  message: SubizaMessage
}

export interface SubizaProactiveTrigger {
  id: string
  messageMarkdown: string
  delaySeconds: number
  oncePerContact?: boolean
}

export interface SubizaTypingActor {
  userId: string
  name: string
  actorType: 'agent' | 'contact'
}
