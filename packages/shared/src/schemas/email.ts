import { z } from 'zod'
import { EMAIL_WEBHOOK_PROVIDER_VALUES } from '../constants'
import { httpUrlSchema } from './url'

export const emailWebhookConfigSchema = z.object({
  webhookProvider: z.enum(EMAIL_WEBHOOK_PROVIDER_VALUES),
  fromEmail: z.string().email(),
  fromName: z.string().trim().min(1).max(120),
  replyDomain: z.string().trim().min(3).max(253),
  apiKey: z.string().trim().min(1),
  webhookSecret: z.string().trim().min(1),
  apiBaseUrl: httpUrlSchema.optional(),
  mailgunDomain: z.string().trim().min(1).max(253).optional()
})

export type EmailWebhookConfigInput = z.infer<typeof emailWebhookConfigSchema>

export const emailImapSmtpConfigSchema = z.object({
  fromEmail: z.string().email(),
  fromName: z.string().trim().min(1).max(120),
  replyDomain: z.string().trim().min(3).max(253),
  smtpHost: z.string().trim().min(1),
  smtpPort: z.coerce.number().int().min(1).max(65535),
  smtpSecure: z.boolean().default(false),
  smtpUser: z.string().trim().min(1),
  smtpPass: z.string().min(1),
  imapHost: z.string().trim().min(1),
  imapPort: z.coerce.number().int().min(1).max(65535),
  imapSecure: z.boolean().default(true),
  imapUser: z.string().trim().min(1),
  imapPass: z.string().min(1),
  imapMailbox: z.string().trim().min(1).default('INBOX'),
  pollIntervalSeconds: z.coerce.number().int().min(10).max(3600).default(30)
})

export type EmailImapSmtpConfigInput = z.infer<typeof emailImapSmtpConfigSchema>

export const createEmailConnectionInputSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('email_webhook'),
    name: z.string().trim().min(1).max(120),
    config: emailWebhookConfigSchema
  }),
  z.object({
    provider: z.literal('email_imap_smtp'),
    name: z.string().trim().min(1).max(120),
    config: emailImapSmtpConfigSchema
  })
])

export type CreateEmailConnectionInput = z.infer<typeof createEmailConnectionInputSchema>

export const emailConnectionSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  provider: z.enum([
    'email_webhook',
    'email_imap_smtp',
    'email_oauth_gmail',
    'email_oauth_microsoft'
  ]),
  name: z.string(),
  status: z.string(),
  fromEmail: z.string(),
  fromName: z.string(),
  replyDomain: z.string(),
  webhookProvider: z.enum(EMAIL_WEBHOOK_PROVIDER_VALUES).optional(),
  webhookUrl: z.string().optional(),
  lastHealthCheckAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type EmailConnectionSummaryDto = z.infer<typeof emailConnectionSummarySchema>

export const emailPreviewInputSchema = z.object({
  subject: z.string().trim().max(200).default('Support Reply'),
  bodyMarkdown: z.string().max(20_000),
  agentName: z.string().trim().max(120).optional()
})

export type EmailPreviewInput = z.infer<typeof emailPreviewInputSchema>

export const emailPreviewResponseSchema = z.object({
  html: z.string(),
  text: z.string()
})

export type EmailPreviewResponseDto = z.infer<typeof emailPreviewResponseSchema>
