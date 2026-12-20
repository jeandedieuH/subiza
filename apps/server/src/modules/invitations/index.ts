import type { SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import type { AppLogger } from '../../libs/logger'
import type { createAuthPlugin } from '../../plugins/auth'
import { InvitationModel } from './model'
import {
  acceptWorkspaceInvitation,
  createWorkspaceInvitation,
  getInvitationPreview,
  listWorkspaceInvitations,
  resendWorkspaceInvitation,
  revokeWorkspaceInvitation,
  signupWithWorkspaceInvitation
} from './service'

export interface CreateWorkspaceInvitationsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  env: AppEnv
  logger: AppLogger
}

export function createWorkspaceInvitationsModule({
  dbClients,
  authPlugin,
  env,
  logger
}: CreateWorkspaceInvitationsModuleInput) {
  return new Elysia({
    name: 'module:workspace-invitations',
    prefix: '/api/v1/workspaces/:workspaceId/invitations'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: InvitationModel.workspaceParams,
        response: {
          200: InvitationModel.listResponse,
          401: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await listWorkspaceInvitations({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/',
      {
        requireAuth: true,
        params: InvitationModel.workspaceParams,
        body: InvitationModel.createBody,
        response: {
          201: InvitationModel.createResponse,
          401: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse,
          404: InvitationModel.errorResponse,
          409: InvitationModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createWorkspaceInvitation({
          dbClients,
          env,
          logger,
          workspaceId: params.workspaceId,
          actorUserId: user.id,
          actorName: user.name,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .post(
      '/:invitationId/resend',
      {
        requireAuth: true,
        params: InvitationModel.invitationParams,
        response: {
          200: InvitationModel.createResponse,
          401: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse,
          404: InvitationModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await resendWorkspaceInvitation({
          dbClients,
          env,
          logger,
          workspaceId: params.workspaceId,
          invitationId: params.invitationId,
          actorUserId: user.id,
          actorName: user.name
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:invitationId',
      {
        requireAuth: true,
        params: InvitationModel.invitationParams,
        response: {
          200: InvitationModel.revokeResponse,
          401: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse,
          404: InvitationModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await revokeWorkspaceInvitation({
          dbClients,
          workspaceId: params.workspaceId,
          invitationId: params.invitationId,
          actorUserId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true as const }
      }
    )
}

export interface CreatePublicInvitationsModuleInput {
  dbClients: DbClients
  auth: SubizaAuth
  authPlugin: ReturnType<typeof createAuthPlugin>
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
  logger: AppLogger
}

export function createPublicInvitationsModule({
  dbClients,
  auth,
  authPlugin,
  env,
  logger
}: CreatePublicInvitationsModuleInput) {
  return new Elysia({ name: 'module:public-invitations', prefix: '/api/v1/invitations' })
    .use(authPlugin)
    .get(
      '/:token',
      {
        params: InvitationModel.tokenParams,
        response: {
          200: InvitationModel.previewResponse,
          404: InvitationModel.errorResponse
        }
      },
      async ({ params, status }) => {
        const result = await getInvitationPreview({ dbClients, token: params.token })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:token/accept',
      {
        requireAuth: true,
        params: InvitationModel.tokenParams,
        response: {
          200: InvitationModel.acceptResponse,
          401: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse,
          404: InvitationModel.errorResponse,
          410: InvitationModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await acceptWorkspaceInvitation({
          dbClients,
          env,
          token: params.token,
          userId: user.id,
          userEmail: user.email,
          userEmailVerified: Boolean(user.emailVerified)
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:token/signup',
      {
        params: InvitationModel.tokenParams,
        body: InvitationModel.signupBody,
        response: {
          201: InvitationModel.signupResponse,
          400: InvitationModel.errorResponse,
          403: InvitationModel.errorResponse,
          404: InvitationModel.errorResponse,
          409: InvitationModel.errorResponse,
          410: InvitationModel.errorResponse,
          500: InvitationModel.errorResponse
        }
      },
      async ({ params, body, request, set, status }) => {
        const result = await signupWithWorkspaceInvitation({
          dbClients,
          auth,
          env,
          logger,
          token: params.token,
          input: body,
          headers: request.headers
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        if (result.setCookies.length > 0) {
          set.headers['set-cookie'] = result.setCookies
        }
        return status(201, result.data)
      }
    )
}
