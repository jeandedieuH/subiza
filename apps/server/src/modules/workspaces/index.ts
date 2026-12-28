import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { WorkspaceModel } from './model'
import {
  addTeamMember,
  checkWorkspaceSlugAvailability,
  createUserWorkspace,
  createWorkspaceTeam,
  deleteWorkspace,
  deleteWorkspaceTeam,
  getWorkspaceCreationEligibility,
  getWorkspaceDetail,
  getWorkspaceEntitlements,
  getWorkspaceHmacSecret,
  listUserWorkspaces,
  listWorkspaceAuditLogs,
  listWorkspaceMembers,
  listWorkspaceTeams,
  removeTeamMember,
  removeWorkspaceMember,
  rotateWorkspaceHmacSecret,
  updateWorkspaceMember,
  updateWorkspaceSettings,
  updateWorkspaceTeam,
  uploadWorkspaceLogo,
  verifyWorkspaceCustomDomain
} from './service'

export interface CreateWorkspacesModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  env: AppEnv
  keyConfig: KeyRingConfig
  storageDriver?: StorageDriver | undefined
}

export function createWorkspacesModule({
  dbClients,
  authPlugin,
  env,
  keyConfig,
  storageDriver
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
    .get(
      '/:workspaceId/entitlements',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getWorkspaceEntitlements({
          dbClients,
          env,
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
          env,
          storageDriver,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:workspaceId/logo',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        body: WorkspaceModel.uploadLogoBody,
        response: {
          200: WorkspaceModel.detailResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse,
          422: WorkspaceModel.errorResponse,
          500: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await uploadWorkspaceLogo({
          dbClients,
          env,
          storageDriver,
          workspaceId: params.workspaceId,
          userId: user.id,
          file: body.file
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:workspaceId/custom-domain/verify',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams
      },
      async ({ params, user, status }) => {
        const result = await verifyWorkspaceCustomDomain({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:workspaceId',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.okResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse,
          409: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteWorkspace({
          dbClients,
          env,
          storageDriver,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
    .get(
      '/:workspaceId/hmac-secret',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.hmacSecretResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getWorkspaceHmacSecret({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:workspaceId/hmac-secret/rotate',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        response: {
          200: WorkspaceModel.hmacSecretResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await rotateWorkspaceHmacSecret({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id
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
          409: WorkspaceModel.errorResponse,
          422: WorkspaceModel.errorResponse,
          500: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createWorkspaceTeam({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .patch(
      '/:workspaceId/teams/:teamId',
      {
        requireAuth: true,
        params: WorkspaceModel.teamParams,
        body: WorkspaceModel.updateTeamBody,
        response: {
          200: WorkspaceModel.teamResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateWorkspaceTeam({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          teamId: params.teamId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:workspaceId/teams/:teamId',
      {
        requireAuth: true,
        params: WorkspaceModel.teamParams,
        response: {
          200: WorkspaceModel.okResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteWorkspaceTeam({
          dbClients,
          workspaceId: params.workspaceId,
          teamId: params.teamId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
    .post(
      '/:workspaceId/teams/:teamId/members',
      {
        requireAuth: true,
        params: WorkspaceModel.teamParams,
        body: WorkspaceModel.addTeamMemberBody,
        response: {
          200: WorkspaceModel.teamResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await addTeamMember({
          dbClients,
          workspaceId: params.workspaceId,
          teamId: params.teamId,
          memberUserId: body.userId,
          actorUserId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:workspaceId/teams/:teamId/members/:memberUserId',
      {
        requireAuth: true,
        params: WorkspaceModel.teamMemberParams,
        response: {
          200: WorkspaceModel.teamResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await removeTeamMember({
          dbClients,
          workspaceId: params.workspaceId,
          teamId: params.teamId,
          memberUserId: params.memberUserId,
          actorUserId: user.id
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
    .patch(
      '/:workspaceId/members/:memberUserId',
      {
        requireAuth: true,
        params: WorkspaceModel.memberParams,
        body: WorkspaceModel.updateMemberBody,
        response: {
          200: WorkspaceModel.memberResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse,
          409: WorkspaceModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateWorkspaceMember({
          dbClients,
          workspaceId: params.workspaceId,
          memberUserId: params.memberUserId,
          actorUserId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:workspaceId/members/:memberUserId',
      {
        requireAuth: true,
        params: WorkspaceModel.memberParams,
        response: {
          200: WorkspaceModel.okResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse,
          404: WorkspaceModel.errorResponse,
          409: WorkspaceModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await removeWorkspaceMember({
          dbClients,
          workspaceId: params.workspaceId,
          memberUserId: params.memberUserId,
          actorUserId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
    .get(
      '/:workspaceId/audit-logs',
      {
        requireAuth: true,
        params: WorkspaceModel.workspaceParams,
        query: WorkspaceModel.auditLogsQuery,
        response: {
          200: WorkspaceModel.auditLogsResponse,
          401: WorkspaceModel.errorResponse,
          403: WorkspaceModel.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listWorkspaceAuditLogs({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          limit: query.limit,
          actionPrefix: query.actionPrefix
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
}
