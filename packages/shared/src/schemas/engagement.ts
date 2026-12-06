import { z } from 'zod'
import { CONVERSATION_CHANNEL_VALUES } from '../constants'
import { httpUrlSchema } from './url'

export const whatsappCloudConfigSchema = z.object({
  accessToken: z.string().min(20),
  appSecret: z.string().min(8),
  phoneNumberId: z.string().min(4),
  businessAccountId: z.string().min(4),
  webhookVerifyToken: z.string().min(8),
  apiVersion: z.string().default('v22.0'),
  apiBaseUrl: httpUrlSchema.default('https://graph.facebook.com'),
  defaultTemplateName: z.string().optional(),
  defaultTemplateLanguage: z.string().default('en_US')
})
export type WhatsAppCloudConfigInput = z.infer<typeof whatsappCloudConfigSchema>

export const createWhatsappConnectionInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  config: whatsappCloudConfigSchema
})
export type CreateWhatsappConnectionInput = z.infer<typeof createWhatsappConnectionInputSchema>

export const whatsappConnectionSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  provider: z.literal('whatsapp'),
  name: z.string(),
  status: z.string(),
  phoneNumberId: z.string(),
  businessAccountId: z.string(),
  webhookUrl: z.string(),
  webhookVerifyTokenPreview: z.string(),
  defaultTemplateName: z.string().nullable(),
  lastHealthCheckAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})
export type WhatsappConnectionSummaryDto = z.infer<typeof whatsappConnectionSummarySchema>

export const whatsappTemplateSchema = z.object({
  id: z.string(),
  connectionId: z.string(),
  name: z.string(),
  language: z.string(),
  category: z.string(),
  status: z.string(),
  bodyText: z.string(),
  variables: z.array(z.string()),
  lastSyncedAt: z.string().nullable()
})
export type WhatsappTemplateDto = z.infer<typeof whatsappTemplateSchema>

export const proactiveTriggerRulesSchema = z.object({
  urlIncludes: z.array(z.string().trim().min(1)).max(12).default([]),
  urlExcludes: z.array(z.string().trim().min(1)).max(12).default([]),
  minTimeOnPageSeconds: z.number().int().min(0).max(3600).default(0),
  events: z.array(z.string().trim().min(1).max(80)).max(12).default([]),
  attributeEquals: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({})
})
export type ProactiveTriggerRules = z.infer<typeof proactiveTriggerRulesSchema>

export const upsertProactiveTriggerInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(10_000).default(100),
  rules: proactiveTriggerRulesSchema,
  messageMarkdown: z.string().trim().min(1).max(1000),
  delaySeconds: z.number().int().min(0).max(3600).default(0),
  oncePerContact: z.boolean().default(true)
})
export type UpsertProactiveTriggerInput = z.infer<typeof upsertProactiveTriggerInputSchema>

export const proactiveTriggerSchema = upsertProactiveTriggerInputSchema.extend({
  id: z.string(),
  workspaceId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
})
export type ProactiveTriggerDto = z.infer<typeof proactiveTriggerSchema>

export const widgetContextSchema = z.object({
  pageUrl: httpUrlSchema.optional(),
  pageTitle: z.string().max(200).optional(),
  timeOnPageSeconds: z.number().int().min(0).max(86_400).default(0),
  events: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  attributes: z.record(z.string(), z.unknown()).default({})
})
export type WidgetContextInput = z.infer<typeof widgetContextSchema>

export const proactiveEvaluationResponseSchema = z.object({
  trigger: z
    .object({
      id: z.string(),
      messageMarkdown: z.string(),
      delaySeconds: z.number().int(),
      oncePerContact: z.boolean()
    })
    .nullable()
})
export type ProactiveEvaluationResponseDto = z.infer<typeof proactiveEvaluationResponseSchema>

export const mobileDeviceRegisterInputSchema = z.object({
  platform: z.enum(['ios', 'android', 'web']),
  pushToken: z.string().trim().min(10).max(512),
  appVersion: z.string().trim().max(40).optional(),
  locale: z.string().trim().max(16).optional(),
  timezone: z.string().trim().max(64).optional()
})
export type MobileDeviceRegisterInput = z.infer<typeof mobileDeviceRegisterInputSchema>

export const csatSubmitInputSchema = z.object({
  token: z.string().min(32),
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional()
})
export type CsatSubmitInput = z.infer<typeof csatSubmitInputSchema>

export const csatRatingSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  score: z.number().int(),
  comment: z.string().nullable(),
  channel: z.string(),
  submittedAt: z.string()
})
export type CsatRatingDto = z.infer<typeof csatRatingSchema>

const metricTotalsSchema = z.object({
  conversationsOpened: z.number(),
  conversationsResolved: z.number(),
  aiDeflected: z.number(),
  humanEscalated: z.number(),
  avgFirstResponseMs: z.number().nullable(),
  p50FirstResponseMs: z.number().nullable().optional(),
  p95FirstResponseMs: z.number().nullable().optional(),
  avgResolutionMs: z.number().nullable(),
  slaPercent: z.number().nullable(),
  aiDeflectionPercent: z.number().nullable(),
  aiTokensTotal: z.number(),
  aiCostUsd: z.number(),
  csatAverage: z.number().nullable(),
  csatCount: z.number()
})

export const analyticsDashboardQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  granularity: z.enum(['hour', 'day']).default('day'),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES).optional()
})
export type AnalyticsDashboardQuery = z.infer<typeof analyticsDashboardQuerySchema>

export const analyticsDashboardResponseSchema = z.object({
  range: z.object({ from: z.string(), to: z.string(), granularity: z.enum(['hour', 'day']) }),
  totals: metricTotalsSchema,
  series: z.array(
    metricTotalsSchema.extend({
      bucketStart: z.string(),
      channel: z.string()
    })
  )
})
export type AnalyticsDashboardResponseDto = z.infer<typeof analyticsDashboardResponseSchema>

export const gdprRequestSchema = z.object({
  id: z.string(),
  contactId: z.string(),
  requestType: z.enum(['export', 'erasure']),
  status: z.string(),
  error: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable()
})
export type GdprRequestDto = z.infer<typeof gdprRequestSchema>
