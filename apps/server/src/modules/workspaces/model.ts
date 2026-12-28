import {
  auditLogEntrySchema,
  createTeamSchema,
  createWorkspaceSchema,
  flexibleIdSchema,
  slugAvailabilityResponseSchema,
  slugAvailabilitySchema,
  teamSummarySchema,
  updateTeamSchema,
  updateWorkspaceMemberSchema,
  updateWorkspaceSchema,
  workspaceCreationEligibilitySchema,
  workspaceDetailSchema,
  workspaceMemberSummarySchema,
  workspaceSummarySchema
} from '@subiza/shared'
import { z } from 'zod'

export const WorkspaceModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  teamParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    teamId: flexibleIdSchema('team')
  }),
  teamMemberParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    teamId: flexibleIdSchema('team'),
    memberUserId: flexibleIdSchema('user')
  }),
  memberParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    memberUserId: flexibleIdSchema('user')
  }),
  listResponse: z.object({
    workspaces: z.array(workspaceSummarySchema)
  }),
  slugAvailabilityQuery: slugAvailabilitySchema,
  slugAvailabilityResponse: slugAvailabilityResponseSchema,
  creationEligibilityResponse: workspaceCreationEligibilitySchema,
  createWorkspaceBody: createWorkspaceSchema,
  createWorkspaceResponse: z.object({
    workspace: workspaceSummarySchema
  }),
  detailResponse: z.object({
    workspace: workspaceDetailSchema
  }),
  okResponse: z.object({
    ok: z.literal(true)
  }),
  hmacSecretResponse: z.object({
    secret: z.string()
  }),
  teamsResponse: z.object({
    teams: z.array(teamSummarySchema)
  }),
  membersResponse: z.object({
    members: z.array(workspaceMemberSummarySchema)
  }),
  updateWorkspaceBody: updateWorkspaceSchema,
  uploadLogoBody: z.object({
    file: z.instanceof(File)
  }),
  createTeamBody: createTeamSchema,
  createTeamResponse: z.object({
    team: teamSummarySchema
  }),
  updateTeamBody: updateTeamSchema,
  teamResponse: z.object({
    team: teamSummarySchema
  }),
  addTeamMemberBody: z.object({
    userId: flexibleIdSchema('user')
  }),
  updateMemberBody: updateWorkspaceMemberSchema,
  memberResponse: z.object({
    member: workspaceMemberSummarySchema
  }),
  auditLogsQuery: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    actionPrefix: z.string().trim().max(64).optional()
  }),
  auditLogsResponse: z.object({
    entries: z.array(auditLogEntrySchema)
  }),
  errorResponse: z.object({
    error: z.string()
  })
}

export type WorkspaceListDto = z.infer<typeof WorkspaceModel.listResponse>
export type WorkspaceDetailDto = z.infer<typeof WorkspaceModel.detailResponse>
export type WorkspaceTeamsDto = z.infer<typeof WorkspaceModel.teamsResponse>
export type WorkspaceMembersDto = z.infer<typeof WorkspaceModel.membersResponse>
export type CreateTeamBody = z.infer<typeof WorkspaceModel.createTeamBody>
export type CreateTeamDto = z.infer<typeof WorkspaceModel.createTeamResponse>
export type UpdateTeamBody = z.infer<typeof WorkspaceModel.updateTeamBody>
export type TeamDto = z.infer<typeof WorkspaceModel.teamResponse>
export type AddTeamMemberBody = z.infer<typeof WorkspaceModel.addTeamMemberBody>
export type UpdateMemberBody = z.infer<typeof WorkspaceModel.updateMemberBody>
export type MemberDto = z.infer<typeof WorkspaceModel.memberResponse>
export type AuditLogsDto = z.infer<typeof WorkspaceModel.auditLogsResponse>
export type HmacSecretDto = z.infer<typeof WorkspaceModel.hmacSecretResponse>
export type CreateWorkspaceBody = z.infer<typeof WorkspaceModel.createWorkspaceBody>
export type CreateWorkspaceDto = z.infer<typeof WorkspaceModel.createWorkspaceResponse>
