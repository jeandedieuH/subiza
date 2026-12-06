export interface ApiChannelConnectionConfig {
  provider: 'api_channel'
  callbackUrl: string
  signingSecret: string
  inboundSecret?: string | undefined
  displayName?: string | undefined
}

export interface ApiChannelInboundMessage {
  externalMessageId: string
  externalContactId: string
  contactName?: string | undefined
  contactEmail?: string | undefined
  conversationExternalId?: string | undefined
  text: string
  attachments?:
    | Array<{ url: string; filename?: string | undefined; mimeType?: string | undefined }>
    | undefined
  replyToExternalMessageId?: string | undefined
  timestamp: Date
}

export interface ApiChannelOutboundEvent {
  type: 'message.created'
  connectionId: string
  conversationId: string
  externalConversationId?: string | undefined
  externalContactId: string
  eventId: string
  bodyMarkdown: string
  actorName?: string | undefined
  replyToExternalMessageId?: string | undefined
  attachments: Array<{ url: string; filename: string; mimeType: string }>
  createdAt: string
}
