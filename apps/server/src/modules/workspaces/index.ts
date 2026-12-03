import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import type { createAuthPlugin } from '../../plugins/auth'
import { WorkspaceModel } from './model'
import {
  createWorkspaceTeam,
  getWorkspaceDetail,
  listUserWorkspaces,
  listWorkspaceMembers,
  listWorkspaceTeams,
  updateWorkspaceSettings
} from './service'

export interface CreateWorkspacesModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
}

export function createWorkspacesModule({ dbClients, authPlugin }: CreateWorkspacesModuleInput) {
  return new Elysia({ name: 'module:workspaces', prefix: '/api/v1/workspaces' })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        response: {
          200: WorkspaceModel.listResponse,
          401: WorkspaceModel.errorResponse
        }
      },
      ({ user }) => listUserWorkspaces({ dbClients, userId: user.id })
    )
    .get(
      '/:workspaceId',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.detailResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getWorkspaceDetail({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .patch(
      '/:workspaceId',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        body: WorkspaceModel.updateWorkspaceBody,
        response: {
          200: WorkspaceModel.detailResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse,
          409: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateWorkspaceSettings({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .get(
      '/:workspaceId/teams',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.teamsResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listWorkspaceTeams({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .get(
      '/:workspaceId/members',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.membersResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listWorkspaceMembers({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:workspaceId/teams',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        body: WorkspaceModel.createTeamBody,
        response: {
          201: WorkspaceModel.createTeamResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          422: WorkspaceModel.errorResponse,
          500: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createWorkspaceTeam({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
}
