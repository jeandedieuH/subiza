import {
  createTeamSchema,
  createWorkspaceSchema,
  flexibleIdSchema,
  slugAvailabilityResponseSchema,
  slugAvailabilitySchema,
  teamSummarySchema,
  updateWorkspaceSchema,
  WORKSPACE_ROLE_VALUES,
  workspaceCreationEligibilitySchema,
  workspaceMemberSummarySchema,
  workspaceSummarySchema
} from '@subiza/shared'
import { z } from 'zod'

export const WorkspaceModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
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
    workspace: z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      role: z.enum(WORKSPACE_ROLE_VALUES),
      planTier: z.string(),
      retentionDays: z.number().int(),
      customDomain: z.string().nullable(),
      createdAt: z.string()
    })
  }),
  teamsResponse: z.object({
    teams: z.array(teamSummarySchema)
  }),
  membersResponse: z.object({
    members: z.array(workspaceMemberSummarySchema)
  }),
  updateWorkspaceBody: updateWorkspaceSchema,
  createTeamBody: createTeamSchema,
  createTeamResponse: z.object({
    team: teamSummarySchema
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
export type CreateWorkspaceBody = z.infer<typeof WorkspaceModel.createWorkspaceBody>
export type CreateWorkspaceDto = z.infer<typeof WorkspaceModel.createWorkspaceResponse>
