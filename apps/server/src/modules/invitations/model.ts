import {
  createInvitationSchema,
  flexibleIdSchema,
  INVITABLE_ROLE_VALUES,
  invitationPreviewSchema,
  invitationSignupSchema,
  invitationSummarySchema
} from '@subiza/shared'
import { z } from 'zod'

export const InvitationModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  invitationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    invitationId: flexibleIdSchema('invitation')
  }),
  tokenParams: z.object({
    token: z.string().trim().min(16).max(128)
  }),
  listResponse: z.object({
    invitations: z.array(invitationSummarySchema)
  }),
  createBody: createInvitationSchema,
  createResponse: z.object({
    invitation: invitationSummarySchema
  }),
  revokeResponse: z.object({
    ok: z.literal(true)
  }),
  previewResponse: invitationPreviewSchema,
  acceptResponse: z.object({
    workspace: z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string()
    }),
    role: z.enum(INVITABLE_ROLE_VALUES)
  }),
  signupBody: invitationSignupSchema,
  signupResponse: z.object({
    workspace: z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string()
    }),
    role: z.enum(INVITABLE_ROLE_VALUES),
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

export type CreateInvitationBody = z.infer<typeof InvitationModel.createBody>
export type InvitationListDto = z.infer<typeof InvitationModel.listResponse>
export type CreateInvitationDto = z.infer<typeof InvitationModel.createResponse>
export type InvitationPreviewDto = z.infer<typeof InvitationModel.previewResponse>
export type AcceptInvitationDto = z.infer<typeof InvitationModel.acceptResponse>
export type InvitationSignupBody = z.infer<typeof InvitationModel.signupBody>
export type InvitationSignupDto = z.infer<typeof InvitationModel.signupResponse>
