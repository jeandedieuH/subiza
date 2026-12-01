import { healthLiveResponseSchema, healthReadyResponseSchema } from '@subiza/shared'
import type { z } from 'zod'

export const HealthModel = {
  liveResponse: healthLiveResponseSchema,
  readyResponse: healthReadyResponseSchema
}

export type HealthLiveDto = z.infer<typeof HealthModel.liveResponse>
export type HealthReadyDto = z.infer<typeof HealthModel.readyResponse>
