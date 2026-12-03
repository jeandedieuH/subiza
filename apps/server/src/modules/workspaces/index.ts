import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { createAuthPlugin } from '../../plugins/auth'
import { WorkspaceModel } from './model'
import {
  checkWorkspaceSlugAvailability,
  createUserWorkspace,
  createWorkspaceTeam,
  getWorkspaceCreationEligibility,
  getWorkspaceDetail,
  listUserWorkspaces,
  listWorkspaceMembers,
  listWorkspaceTeams,
  updateWorkspaceSettings
} from './service'

export interface CreateWorkspacesModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  env: AppEnv
  keyConfig: KeyRingConfig
}

export function createWorkspacesModule({
  dbClients,
  authPlugin,
  env,
  keyConfig
}: CreateWorkspacesModuleInput) {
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
      '/slug-availability',
      {
        requireAuth: true,
        query: WorkspaceModel.slugAvailabilityQuery,
        response: {
          200: WorkspaceModel.slugAvailabilityResponse,
          401: WorkspaceModel.errorResponse
        }
      },
      ({ query }) => checkWorkspaceSlugAvailability({ dbClients, slug: query.slug })
    )
    .get(
      '/creation-eligibility',
      {
        requireAuth: true,
        response: {
          200: WorkspaceModel.creationEligibilityResponse,
          401: WorkspaceModel.errorResponse
        }
      },
      ({ user }) =>
        getWorkspaceCreationEligibility({
          dbClients,
          env,
          userId: user.id,
          emailVerified: Boolean(user.emailVerified)
        })
    )
    .post(
      '/',
      {
        requireAuth: true,
        body: WorkspaceModel.createWorkspaceBody,
        response: {
          201: WorkspaceModel.createWorkspaceResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          409: WorkspaceModel.errorResponse
        }
      },
      async ({ body, user, status }) => {
        const result = await createUserWorkspace({
          dbClients,
          env,
          keyConfig,
          userId: user.id,
          emailVerified: Boolean(user.emailVerified),
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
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
