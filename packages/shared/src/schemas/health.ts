import { z } from 'zod'

export const healthLiveResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('subiza-server'),
  timestamp: z.string()
})

export type HealthLiveResponse = z.infer<typeof healthLiveResponseSchema>

export const healthReadyResponseSchema = z.object({
  status: z.enum(['ready', 'degraded']),
  checks: z.object({
    postgres: z.enum(['ok', 'error']),
    valkey: z.enum(['ok', 'error', 'skipped']).optional()
  }),
  timestamp: z.string()
})

export type HealthReadyResponse = z.infer<typeof healthReadyResponseSchema>
