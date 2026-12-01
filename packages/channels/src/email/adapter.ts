import nodemailer from 'nodemailer'
import { sendViaSmtp, sendViaWebhookApi } from './outbound'
import type { EmailChannelAdapter, EmailConnectionConfig, OutboundEmailPayload } from './types'

export function createEmailChannelAdapter(config: EmailConnectionConfig): EmailChannelAdapter {
  if (config.provider === 'email_webhook') {
    return {
      provider: 'email_webhook',
      sendOutbound(payload: OutboundEmailPayload) {
        return sendViaWebhookApi(config, payload)
      },
      async verifyConnection() {
        if (!config.apiKey || !config.webhookSecret) {
          return { ok: false, error: 'Missing API key or webhook secret' }
        }
        return { ok: true }
      }
    }
  }

  return {
    provider: 'email_imap_smtp',
    sendOutbound(payload: OutboundEmailPayload) {
      return sendViaSmtp(config, payload)
    },
    async verifyConnection() {
      try {
        const transport = nodemailer.createTransport({
          host: config.smtpHost,
          port: config.smtpPort,
          secure: config.smtpSecure,
          auth: {
            user: config.smtpUser,
            pass: config.smtpPass
          }
        })
        await transport.verify()
        return { ok: true }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'SMTP verification failed'
        }
      }
    }
  }
}
