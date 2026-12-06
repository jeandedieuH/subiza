export type MetaChannelProvider = 'instagram' | 'facebook_messenger'

export interface MetaConnectionConfig {
  provider: MetaChannelProvider
  accessToken: string
  appSecret: string
  webhookVerifyToken: string
  pageId: string
  instagramBusinessAccountId?: string | undefined
  apiVersion?: string | undefined
  apiBaseUrl?: string | undefined
}

export interface MetaInboundAttachment {
  type: string
  url?: string | undefined
  payloadId?: string | undefined
  mimeType?: string | undefined
  filename?: string | undefined
}

export interface MetaInboundMessage {
  provider: MetaChannelProvider
  externalMessageId: string
  senderId: string
  recipientId: string
  text?: string | undefined
  attachments: MetaInboundAttachment[]
  timestamp: Date
  replyToExternalMessageId?: string | undefined
  storyId?: string | undefined
  isStoryMention: boolean
  isEcho: boolean
}

export interface MetaStatusUpdate {
  provider: MetaChannelProvider
  externalMessageId: string
  status: 'delivered' | 'read'
  timestamp: Date
}

export interface MetaWebhookPayload {
  messages: MetaInboundMessage[]
  statuses: MetaStatusUpdate[]
}

export interface MetaSendResult {
  externalMessageId: string
  recipientId: string
}
