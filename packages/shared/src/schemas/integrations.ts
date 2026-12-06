import { z } from 'zod'
import { ENGINEERING_PROVIDER_VALUES } from '../constants'
import { httpUrlSchema } from './url'

export const slackConnectionConfigSchema = z.object({
  botToken: z.string().trim().min(1),
  signingSecret: z.string().trim().min(1),
  teamId: z.string().trim().min(1).optional(),
  defaultChannel: z.string().trim().min(1).optional(),
  alertsOnly: z.boolean().optional()
})

export const discordConnectionConfigSchema = z.object({
  botToken: z.string().trim().min(1),
  publicKey: z.string().trim().min(1).optional(),
  applicationId: z.string().trim().min(1).optional(),
  guildId: z.string().trim().min(1).optional(),
  defaultChannelId: z.string().trim().min(1).optional(),
  channelIds: z.array(z.string().trim().min(1)).max(25).optional()
})

export const githubConnectionConfigSchema = z.object({
  token: z.string().trim().min(1),
  owner: z.string().trim().min(1).max(120),
  repo: z.string().trim().min(1).max(160),
  webhookSecret: z.string().trim().min(1).optional()
})

export const linearConnectionConfigSchema = z.object({
  apiKey: z.string().trim().min(1),
  teamId: z.string().trim().min(1),
  webhookSecret: z.string().trim().min(1).optional()
})

export const createIntegrationConnectionInputSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('slack'),
    name: z.string().trim().min(1).max(120),
    config: slackConnectionConfigSchema
  }),
  z.object({
    provider: z.literal('discord'),
    name: z.string().trim().min(1).max(120),
    config: discordConnectionConfigSchema
  }),
  z.object({
    provider: z.literal('github'),
    name: z.string().trim().min(1).max(120),
    config: githubConnectionConfigSchema
  }),
  z.object({
    provider: z.literal('linear'),
    name: z.string().trim().min(1).max(120),
    config: linearConnectionConfigSchema
  })
])

export type CreateIntegrationConnectionInput = z.infer<
  typeof createIntegrationConnectionInputSchema
>

export const integrationConnectionSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  provider: z.enum(ENGINEERING_PROVIDER_VALUES),
  name: z.string(),
  status: z.string(),
  details: z.record(z.string(), z.string()),
  webhookUrl: z.string().nullable(),
  lastHealthCheckAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type IntegrationConnectionSummaryDto = z.infer<typeof integrationConnectionSummarySchema>

export const externalThreadLinkSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  conversationId: z.string(),
  provider: z.enum(ENGINEERING_PROVIDER_VALUES),
  externalId: z.string(),
  externalUrl: z.string().nullable(),
  status: z.string().nullable(),
  meta: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type ExternalThreadLinkDto = z.infer<typeof externalThreadLinkSchema>

export const linkExistingIssueInputSchema = z.object({
  provider: z.enum(['github', 'linear']),
  conversationId: z.string().trim().min(1),
  connectionId: z.string().trim().min(1).optional(),
  externalId: z.string().trim().min(1).max(240),
  externalUrl: httpUrlSchema.optional()
})

export type LinkExistingIssueInput = z.infer<typeof linkExistingIssueInputSchema>

export const createIssueInputSchema = z.object({
  provider: z.enum(['github', 'linear']),
  conversationId: z.string().trim().min(1),
  connectionId: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1).max(240),
  body: z.string().max(20_000).default('')
})

export type CreateIssueInput = z.infer<typeof createIssueInputSchema>

export const integrationActionResultSchema = z.object({
  link: externalThreadLinkSchema,
  created: z.boolean()
})

export type IntegrationActionResultDto = z.infer<typeof integrationActionResultSchema>

export const integrationEventAckSchema = z.object({
  ok: z.boolean(),
  deduplicated: z.boolean().optional(),
  conversationId: z.string().optional(),
  error: z.string().optional()
})

export type IntegrationEventAckDto = z.infer<typeof integrationEventAckSchema>
