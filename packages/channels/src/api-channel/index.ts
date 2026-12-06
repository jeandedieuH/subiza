import { z } from 'zod'
import type { ApiChannelInboundMessage } from './types'

export * from './security'
export * from './types'

export const apiChannelInboundWebhookSchema = z.object({
  externalMessageId: z.string().trim().min(1).max(200),
  externalContactId: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(200).optional(),
  contactEmail: z.string().email().optional(),
  conversationExternalId: z.string().trim().max(200).optional(),
  text: z.string().trim().min(1).max(20_000),
  attachments: z
    .array(
      z.object({
        url: z.string().url(),
        filename: z.string().trim().max(240).optional(),
        mimeType: z.string().trim().max(120).optional()
      })
    )
    .max(10)
    .optional(),
  replyToExternalMessageId: z.string().trim().max(200).optional(),
  timestamp: z.string().datetime().optional()
})

/** Validates and normalizes a signed inbound API-channel webhook body. */
export function normalizeApiChannelInboundMessage(input: unknown): ApiChannelInboundMessage | null {
  const parsed = apiChannelInboundWebhookSchema.safeParse(input)
  if (!parsed.success) return null
  return {
    ...parsed.data,
    timestamp: parsed.data.timestamp ? new Date(parsed.data.timestamp) : new Date()
  }
}
