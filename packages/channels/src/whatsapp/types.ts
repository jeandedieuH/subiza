export interface WhatsAppCloudConfig {
  accessToken: string
  appSecret: string
  phoneNumberId: string
  businessAccountId: string
  webhookVerifyToken: string
  apiVersion: string
  apiBaseUrl: string
  defaultTemplateName?: string | undefined
  defaultTemplateLanguage: string
}

export interface WhatsAppMediaReference {
  id: string
  mimeType?: string | undefined
  sha256?: string | undefined
  filename?: string | undefined
  caption?: string | undefined
}

export interface NormalizedInboundWhatsAppMessage {
  waMessageId: string
  from: string
  type: string
  text?: string | undefined
  media?: WhatsAppMediaReference | undefined
  timestamp: Date
  replyToMessageId?: string | undefined
}

export interface WhatsAppWebhookPayload {
  messages: NormalizedInboundWhatsAppMessage[]
  statuses: Array<{ waMessageId: string; status: string; timestamp: Date }>
}

export interface WhatsAppSendResult {
  waMessageId: string
}

export interface WhatsAppTemplateSummary {
  name: string
  language: string
  category: string
  status: string
  bodyText: string
  components: unknown[]
  variables: string[]
}
