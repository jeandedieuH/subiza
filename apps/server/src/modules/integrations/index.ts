import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { isValidUuid, safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import { IntegrationModel as M } from './model'
import {
  createEngineeringIssue,
  createIntegrationConnection,
  deleteIntegrationConnection,
  linkExistingIssue,
  listExternalThreadLinks,
  listIntegrationConnections
} from './service'

export function createIntegrationsModule({
  dbClients,
  authPlugin,
  keyConfig,
  realtimeHub,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
}) {
  return new Elysia({ name: 'module:integrations', prefix: '/api/v1/workspaces' })
    .use(authPlugin)
    .onBeforeHandle(async ({ params, status }) => {
      const raw = (params as { workspaceId?: string }).workspaceId
      if (!raw) return
      const workspaceId =
        safeParsePublicId('workspace', raw) ?? (isValidUuid(raw) ? raw.toLowerCase() : null)
      if (!workspaceId) return
      if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'integrations' }))) {
        return status(403, { error: featureError('integrations') })
      }
    })
    .get(
      '/:workspaceId/integrations',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: { 200: M.connectionsResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, user, status }) => {
        const result = await listIntegrationConnections({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { connections: result.connections }
      }
    )
    .post(
      '/:workspaceId/integrations',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.createConnectionBody,
        response: {
          200: M.connectionResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          500: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createIntegrationConnection({
          dbClients,
          keyConfig,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { connection: result.connection }
      }
    )
    .delete(
      '/:workspaceId/integrations/:connectionId',
      { requireAuth: true, params: M.connectionParams },
      async ({ params, user, status }) => {
        const result = await deleteIntegrationConnection({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          connectionId: params.connectionId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .get(
      '/:workspaceId/integrations/links',
      {
        requireAuth: true,
        params: M.workspaceParams,
        response: { 200: M.linksResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, user, status }) => {
        const result = await listExternalThreadLinks({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { links: result.links }
      }
    )
    .post(
      '/:workspaceId/integrations/issues/link',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.linkIssueBody,
        response: { 200: M.issueResponse, 401: M.errorResponse, 403: M.errorResponse }
      },
      async ({ params, body, user, status }) => {
        const conversationId =
          safeParsePublicId('conversation', body.conversationId) ?? body.conversationId
        const result = await linkExistingIssue({
          dbClients,
          realtimeHub,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: { ...body, conversationId }
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { link: result.link, created: result.created }
      }
    )
    .post(
      '/:workspaceId/integrations/issues',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.createIssueBody,
        response: {
          200: M.issueResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse,
          502: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const conversationId =
          safeParsePublicId('conversation', body.conversationId) ?? body.conversationId
        const connectionId = body.connectionId
          ? (safeParsePublicId('channelConnection', body.connectionId) ?? body.connectionId)
          : undefined
        const result = await createEngineeringIssue({
          dbClients,
          keyConfig,
          realtimeHub,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: { ...body, conversationId, ...(connectionId ? { connectionId } : {}) }
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { link: result.link, created: result.created }
      }
    )
}
