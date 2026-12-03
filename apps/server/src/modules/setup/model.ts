import { initializeSetupSchema, instanceInfoSchema } from '@subiza/shared'
import { z } from 'zod'

export const SetupModel = {
  statusResponse: z.object({
    initialized: z.boolean()
  }),
  instanceResponse: instanceInfoSchema,
  initializeBody: initializeSetupSchema,
  initializeResponse: z.object({
    workspace: z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string()
    }),
    user: z.object({
      id: z.string(),
      email: z.string(),
      name: z.string()
    })
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type SetupStatusDto = z.infer<typeof SetupModel.statusResponse>
export type InitializeSetupBody = z.infer<typeof SetupModel.initializeBody>
export type InitializeSetupDto = z.infer<typeof SetupModel.initializeResponse>
