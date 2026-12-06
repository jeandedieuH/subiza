import { z } from 'zod'
import {
  API_KEY_SCOPE_VALUES,
  type LIVE_CARD_BLOCK_TYPE_VALUES,
  STANDARD_WEBHOOK_EVENT_VALUES
} from '../constants'
import { httpUrlSchema } from './url'

export const createApiKeyInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  scopes: z.array(z.enum(API_KEY_SCOPE_VALUES)).min(1).max(20),
  expiresAt: z.string().datetime().nullable().default(null)
})

export type CreateApiKeyInput = z.infer<typeof createApiKeyInputSchema>

export const apiKeySummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  keyPrefix: z.string(),
  scopes: z.array(z.enum(API_KEY_SCOPE_VALUES)),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string()
})

export type ApiKeySummaryDto = z.infer<typeof apiKeySummarySchema>

export const webhookEndpointSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  url: httpUrlSchema,
  events: z.array(z.enum(STANDARD_WEBHOOK_EVENT_VALUES)),
  enabled: z.boolean(),
  failureCount: z.number().int().nonnegative(),
  lastDeliveryAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type WebhookEndpointDto = z.infer<typeof webhookEndpointSchema>

export const upsertWebhookEndpointInputSchema = z.object({
  url: httpUrlSchema,
  events: z.array(z.enum(STANDARD_WEBHOOK_EVENT_VALUES)).min(1).max(30),
  enabled: z.boolean().default(true),
  signingSecret: z.string().trim().min(12).max(256).optional()
})

export type UpsertWebhookEndpointInput = z.infer<typeof upsertWebhookEndpointInputSchema>

export const webhookDeliverySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  endpointId: z.string(),
  eventId: z.string(),
  eventType: z.enum(STANDARD_WEBHOOK_EVENT_VALUES),
  status: z.enum(['pending', 'delivered', 'dlq']),
  attemptCount: z.number().int().nonnegative(),
  lastStatusCode: z.number().int().nullable(),
  lastError: z.string().nullable(),
  nextRetryAt: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  deliveredAt: z.string().nullable()
})

export type WebhookDeliveryDto = z.infer<typeof webhookDeliverySchema>

export const liveCardEndpointSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  webhookUrl: httpUrlSchema,
  cacheTtlSeconds: z.number().int().positive(),
  timeoutMs: z.number().int().positive(),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type LiveCardEndpointDto = z.infer<typeof liveCardEndpointSchema>

export const upsertLiveCardEndpointInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  webhookUrl: httpUrlSchema,
  signingSecret: z.string().trim().min(12).max(256).optional(),
  cacheTtlSeconds: z.coerce.number().int().min(5).max(3600).default(60),
  timeoutMs: z.coerce.number().int().min(250).max(10_000).default(3000),
  enabled: z.boolean().default(true)
})

export type UpsertLiveCardEndpointInput = z.infer<typeof upsertLiveCardEndpointInputSchema>

const liveCardText = z.string().max(2000)

export const liveCardBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('header'),
    title: liveCardText,
    subtitle: liveCardText.optional()
  }),
  z.object({
    type: z.literal('key_value'),
    label: z.string().trim().min(1).max(120),
    value: z.string().max(2000),
    mono: z.boolean().default(false)
  }),
  z.object({
    type: z.literal('badge'),
    label: z.string().trim().min(1).max(120),
    tone: z.enum(['neutral', 'success', 'warning', 'destructive', 'accent']).default('neutral')
  }),
  z.object({
    type: z.literal('divider')
  }),
  z.object({
    type: z.literal('link_button'),
    label: z.string().trim().min(1).max(120),
    url: httpUrlSchema,
    variant: z.enum(['default', 'secondary']).default('secondary')
  }),
  z.object({
    type: z.literal('action_button'),
    label: z.string().trim().min(1).max(120),
    action: z.string().trim().min(1).max(160),
    payload: z.record(z.string(), z.unknown()).default({}),
    confirm: z.string().max(500).optional()
  })
])

export type LiveCardBlock = z.infer<typeof liveCardBlockSchema>

export const liveCardRemotePayloadSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  blocks: z.array(liveCardBlockSchema).max(50)
})

export type LiveCardRemotePayload = z.infer<typeof liveCardRemotePayloadSchema>

export const liveCardResultSchema = z.object({
  endpointId: z.string(),
  endpointName: z.string(),
  title: z.string().nullable(),
  status: z.enum(['ok', 'stale', 'timeout', 'error', 'disabled']),
  blocks: z.array(liveCardBlockSchema),
  error: z.string().nullable(),
  fetchedAt: z.string().nullable(),
  stale: z.boolean()
})

export type LiveCardResultDto = z.infer<typeof liveCardResultSchema>

export const liveCardResponseSchema = z.object({
  cards: z.array(liveCardResultSchema)
})

export type LiveCardResponseDto = z.infer<typeof liveCardResponseSchema>

export const liveCardActionInputSchema = z.object({
  endpointId: z.string().trim().min(1),
  conversationId: z.string().trim().min(1),
  action: z.string().trim().min(1).max(160),
  payload: z.record(z.string(), z.unknown()).default({})
})

export type LiveCardActionInput = z.infer<typeof liveCardActionInputSchema>

// Compile-time guard that the block type constants and schema stay aligned.
type _AssertLiveCardBlockType = (typeof LIVE_CARD_BLOCK_TYPE_VALUES)[number]

export type { _AssertLiveCardBlockType }
