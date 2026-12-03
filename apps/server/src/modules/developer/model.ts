import {
  apiKeySummarySchema,
  createApiKeyInputSchema,
  flexibleIdSchema,
  liveCardActionInputSchema,
  liveCardEndpointSchema,
  liveCardResponseSchema,
  liveCardResultSchema,
  upsertLiveCardEndpointInputSchema,
  upsertWebhookEndpointInputSchema,
  webhookDeliverySchema,
  webhookEndpointSchema
} from '@subiza/shared'
import { z } from 'zod'

export const DeveloperModel = {
  workspaceParams: z.object({ workspaceId: flexibleIdSchema('workspace') }),
  apiKeyParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    apiKeyId: flexibleIdSchema('apiKey')
  }),
  webhookParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    webhookId: flexibleIdSchema('webhook')
  }),
  liveCardParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    liveCardId: flexibleIdSchema('liveCard')
  }),
  conversationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    conversationId: flexibleIdSchema('conversation')
  }),
  deliveryParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    deliveryId: z.string().uuid()
  }),
  createApiKeyBody: createApiKeyInputSchema,
  upsertWebhookBody: upsertWebhookEndpointInputSchema,
  upsertLiveCardBody: upsertLiveCardEndpointInputSchema,
  liveCardActionBody: liveCardActionInputSchema.omit({ endpointId: true, conversationId: true }),
  apiKeysResponse: z.object({ apiKeys: z.array(apiKeySummarySchema) }),
  apiKeyCreateResponse: z.object({ apiKey: apiKeySummarySchema, plaintextKey: z.string() }),
  webhooksResponse: z.object({ webhooks: z.array(webhookEndpointSchema) }),
  webhookResponse: z.object({
    webhook: webhookEndpointSchema,
    signingSecret: z.string().optional()
  }),
  deliveriesResponse: z.object({ deliveries: z.array(webhookDeliverySchema) }),
  deliveryResponse: z.object({ delivery: webhookDeliverySchema }),
  liveCardsResponse: z.object({ endpoints: z.array(liveCardEndpointSchema) }),
  liveCardEndpointResponse: z.object({
    endpoint: liveCardEndpointSchema,
    signingSecret: z.string().optional()
  }),
  liveCardsForConversationResponse: liveCardResponseSchema,
  liveCardActionResponse: z.object({ ok: z.boolean(), card: liveCardResultSchema.nullable() }),
  errorResponse: z.object({ error: z.string() })
}
