import { attachmentSchema, flexibleIdSchema } from '@subiza/shared'
import { z } from 'zod'

export const AttachmentModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  attachmentParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    attachmentId: flexibleIdSchema('attachment')
  }),
  widgetAttachmentParams: z.object({
    attachmentId: flexibleIdSchema('attachment')
  }),
  uploadBody: z.object({
    file: z.instanceof(File)
  }),
  uploadResponse: z.object({
    attachment: attachmentSchema
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type UploadAttachmentDto = z.infer<typeof AttachmentModel.uploadResponse>
