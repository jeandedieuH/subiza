export interface TelegramConnectionConfig {
  provider: 'telegram'
  botToken: string
  webhookSecretToken: string
  apiBaseUrl?: string | undefined
}

export interface TelegramInboundMessage {
  externalMessageId: string
  chatId: string
  senderId: string
  senderName?: string | undefined
  username?: string | undefined
  text?: string | undefined
  attachments: Array<{
    type: 'photo' | 'video' | 'audio' | 'voice' | 'document'
    fileId: string
    filename?: string | undefined
    mimeType?: string | undefined
    fileSize?: number | undefined
  }>
  timestamp: Date
  replyToExternalMessageId?: string | undefined
}

export interface TelegramSendResult {
  externalMessageId: string
  chatId: string
}
