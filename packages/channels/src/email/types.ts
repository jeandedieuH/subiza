import type { EmailWebhookProvider } from '@subiza/shared'

export interface EmailAddressInfo {
  email: string
  name?: string | undefined
}

export interface InboundEmailAttachment {
  filename: string
  mimeType: string
  content: Uint8Array
  contentId?: string | undefined
}

export interface NormalizedInboundEmail {
  provider: EmailWebhookProvider | 'imap'
  messageId: string
  inReplyTo?: string | undefined
  references: string[]
  from: EmailAddressInfo
  to: EmailAddressInfo[]
  cc: EmailAddressInfo[]
  replyTo?: EmailAddressInfo[] | undefined
  subject: string
  textBody?: string | undefined
  htmlBody?: string | undefined
  headers: Record<string, string>
  attachments: InboundEmailAttachment[]
  receivedAt: Date
}

export interface OutboundEmailAttachment {
  filename: string
  mimeType: string
  content: Uint8Array
}

export interface OutboundEmailPayload {
  to: EmailAddressInfo[]
  cc?: EmailAddressInfo[] | undefined
  bcc?: EmailAddressInfo[] | undefined
  subject: string
  html: string
  text: string
  replyTo: string
  inReplyTo?: string | undefined
  references?: string[] | undefined
  messageId?: string | undefined
  attachments?: OutboundEmailAttachment[] | undefined
}

export interface OutboundEmailResult {
  messageId: string
  providerMessageId?: string | undefined
}

export interface EmailWebhookConnectionConfig {
  provider: 'email_webhook'
  webhookProvider: EmailWebhookProvider
  fromEmail: string
  fromName: string
  replyDomain: string
  apiKey: string
  webhookSecret: string
  apiBaseUrl?: string | undefined
  mailgunDomain?: string | undefined
}

export interface EmailImapSmtpConnectionConfig {
  provider: 'email_imap_smtp'
  fromEmail: string
  fromName: string
  replyDomain: string
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUser: string
  smtpPass: string
  smtpAccessToken?: string | undefined
  imapHost: string
  imapPort: number
  imapSecure: boolean
  imapUser: string
  imapPass: string
  imapAccessToken?: string | undefined
  imapMailbox: string
  pollIntervalSeconds: number
}

export type EmailConnectionConfig = EmailWebhookConnectionConfig | EmailImapSmtpConnectionConfig

export interface EmailChannelAdapter {
  readonly provider: 'email_webhook' | 'email_imap_smtp'
  sendOutbound(payload: OutboundEmailPayload): Promise<OutboundEmailResult>
  verifyConnection(): Promise<{ ok: boolean; error?: string }>
}
