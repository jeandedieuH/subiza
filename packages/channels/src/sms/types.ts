export interface TwilioSmsConnectionConfig {
  provider: 'twilio_sms'
  accountSid: string
  authToken: string
  fromNumber: string
  apiBaseUrl?: string | undefined
  statusCallbackUrl?: string | undefined
}

export interface TwilioInboundSms {
  externalMessageId: string
  from: string
  to: string
  text: string
  media: Array<{ url: string; contentType?: string | undefined }>
  receivedAt: Date
}

export interface TwilioStatusUpdate {
  externalMessageId: string
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'undelivered'
  errorCode?: string | undefined
  timestamp: Date
}

export interface TwilioSendResult {
  externalMessageId: string
  status: string
}
