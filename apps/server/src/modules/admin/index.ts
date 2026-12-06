import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { hasMinimumPlatformRole, toPublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimePubSub } from '../../libs/pubsub'
import type { createAuthPlugin } from '../../plugins/auth'
import {
  createAdminAiModel,
  deleteAdminAiModel,
  executeAdminPlayground,
  getAdminGatewayCredits,
  listAdminAiModels,
  listAdminAiProviders,
  listAdminRoutingProfiles,
  queueFleetOrWorkspaceReindex,
  syncAdminGatewayModels,
  testAdminAiProvider,
  updateAdminAiModel,
  updateAdminKillSwitch,
  upsertAdminAiProvider,
  upsertAdminRoutingProfile
} from './ai-service'
import {
  getAdminAiEconomics,
  getAdminAnalyticsOverview,
  getAdminOverview
} from './analytics-service'
import { extractRequestIp, listPlatformAuditLogs } from './audit'
import { AdminModel } from './model'
import {
  createAdminImpersonationSession,
  exchangeAdminImpersonationToken,
  getAdminWorkspaceDetail,
  listAdminUsers,
  listAdminWorkspaces,
  revokeAdminImpersonationSession,
  revokeAdminUserSessions,
  triggerAdminWorkspaceRollup,
  updateAdminUser,
  updateAdminWorkspace
} from './service'
import {
  cancelPgBossJob,
  getAdminPlatformSettings,
  getAdminSystemHealth,
  retryPgBossJob,
  updateAdminPlatformSettings
} from './system-service'

export function createAdminModule({
  dbClients,
  authPlugin,
  keyConfig,
  env,
  jobQueue,
  pubsub
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  env: AppEnv
  jobQueue: JobQueue | null
  pubsub?: RealtimePubSub | null | undefined
}) {
  const getIp = (headers: Headers) =>
    extractRequestIp(headers, { trustProxyHeaders: env.TRUST_PROXY_HEADERS })

  return new Elysia({ name: 'module:admin', prefix: '/api/v1/admin' })
    .use(authPlugin)
    .get(
      '/me',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.meResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ user, platformRole }) => ({
        user: {
          id: toPublicId('user', user.id),
          name: user.name,
          email: user.email,
          platformRole,
          twoFactorEnabled: Boolean((user as { twoFactorEnabled?: boolean }).twoFactorEnabled)
        },
        deploymentMode: env.SUBIZA_DEPLOYMENT_MODE
      })
    )
    .get(
      '/overview',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.overviewResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => getAdminOverview({ dbClients, keyConfig, env })
    )
    .get(
      '/ai/providers',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.providersResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => listAdminAiProviders({ dbClients, env })
    )
    .put(
      '/ai/providers/:provider',
      {
        requirePlatformAdmin: true,
        params: AdminModel.providerParams,
        body: AdminModel.upsertProviderBody,
        response: {
          200: AdminModel.providerResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          422: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        try {
          return await upsertAdminAiProvider({
            dbClients,
            keyConfig,
            env,
            pubsub,
            provider: params.provider,
            input: body,
            actorUserId: user.id,
            ipAddress: getIp(request.headers)
          })
        } catch (err) {
          return status(422, {
            error: err instanceof Error ? err.message : 'Invalid provider config'
          })
        }
      }
    )
    .post(
      '/ai/providers/:provider/test',
      {
        requirePlatformAdmin: true,
        params: AdminModel.providerParams,
        response: {
          200: AdminModel.testProviderResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return testAdminAiProvider({
          dbClients,
          keyConfig,
          env,
          provider: params.provider,
          actorUserId: user.id,
          ipAddress: extractRequestIp(request.headers, {
            trustProxyHeaders: env.TRUST_PROXY_HEADERS
          })
        })
      }
    )
    .get(
      '/ai/gateway/credits',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.gatewayCreditsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => getAdminGatewayCredits({ dbClients, keyConfig, env })
    )
    .post(
      '/ai/gateway/sync-models',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.gatewaySyncResponse,
          400: AdminModel.errorResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await syncAdminGatewayModels({
          dbClients,
          keyConfig,
          env,
          pubsub,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/ai/models',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.modelsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => listAdminAiModels({ dbClients })
    )
    .post(
      '/ai/models',
      {
        requirePlatformAdmin: true,
        body: AdminModel.createModelBody,
        response: {
          201: AdminModel.modelResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          409: AdminModel.errorResponse
        }
      },
      async ({ body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await createAdminAiModel({
          dbClients,
          pubsub,
          input: body,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return result.ok
          ? status(201, { model: result.model })
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/ai/models/:modelId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.modelParams,
        body: AdminModel.updateModelBody,
        response: {
          200: AdminModel.modelResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await updateAdminAiModel({
          dbClients,
          pubsub,
          modelId: params.modelId,
          input: body,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return result.ok
          ? { model: result.model }
          : status(result.statusCode, { error: result.error })
      }
    )
    .delete(
      '/ai/models/:modelId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.modelParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await deleteAdminAiModel({
          dbClients,
          pubsub,
          modelId: params.modelId,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/ai/routing',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.routingListResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => listAdminRoutingProfiles({ dbClients })
    )
    .put(
      '/ai/routing/:scope/:scopeKey',
      {
        requirePlatformAdmin: true,
        params: AdminModel.routingParams,
        body: AdminModel.upsertRoutingBody,
        response: {
          200: AdminModel.routingResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return upsertAdminRoutingProfile({
          dbClients,
          pubsub,
          scope: params.scope,
          scopeKey: params.scopeKey,
          input: body,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
      }
    )
    .post(
      '/ai/playground',
      {
        requirePlatformAdmin: true,
        body: AdminModel.playgroundBody,
        response: {
          200: AdminModel.playgroundResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return executeAdminPlayground({
          dbClients,
          keyConfig,
          env,
          input: body,
          actorUserId: user.id,
          ipAddress: extractRequestIp(request.headers, {
            trustProxyHeaders: env.TRUST_PROXY_HEADERS
          })
        })
      }
    )
    .post(
      '/ai/kill-switch',
      {
        requirePlatformAdmin: true,
        body: AdminModel.killSwitchBody,
        response: {
          200: AdminModel.killSwitchResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return updateAdminKillSwitch({
          dbClients,
          pubsub,
          input: body,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
      }
    )
    .post(
      '/ai/reindex-all',
      {
        requirePlatformAdmin: true,
        body: AdminModel.reindexAllBody,
        response: {
          202: AdminModel.reindexAllResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const data = await queueFleetOrWorkspaceReindex({
          dbClients,
          keyConfig,
          env,
          jobQueue,
          actorUserId: user.id,
          reason: body.reason,
          ipAddress: getIp(request.headers)
        })
        return status(202, data)
      }
    )
    .get(
      '/workspaces',
      {
        requirePlatformAdmin: true,
        query: AdminModel.workspacesQuery,
        response: {
          200: AdminModel.workspacesResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ query }) =>
        listAdminWorkspaces({
          dbClients,
          keyConfig,
          env,
          search: query.search,
          planTier: query.planTier,
          status: query.status,
          limit: query.limit
        })
    )
    .get(
      '/workspaces/:workspaceId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.workspaceParams,
        response: {
          200: AdminModel.workspaceDetailResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, status }) => {
        const result = await getAdminWorkspaceDetail({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId
        })
        return result.ok
          ? { workspace: result.workspace }
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/workspaces/:workspaceId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.workspaceParams,
        body: AdminModel.updateWorkspaceBody,
        response: {
          200: AdminModel.workspaceDetailResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await updateAdminWorkspace({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          input: body,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return result.ok
          ? { workspace: result.workspace }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/workspaces/:workspaceId/rollup',
      {
        requirePlatformAdmin: true,
        params: AdminModel.workspaceParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      ({ params, user, request }) =>
        triggerAdminWorkspaceRollup({
          dbClients,
          workspaceId: params.workspaceId,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
    )
    .post(
      '/workspaces/:workspaceId/reindex',
      {
        requirePlatformAdmin: true,
        params: AdminModel.workspaceParams,
        response: {
          202: AdminModel.reindexAllResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const data = await queueFleetOrWorkspaceReindex({
          dbClients,
          keyConfig,
          env,
          jobQueue,
          workspaceId: params.workspaceId,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
        return status(202, data)
      }
    )
    .post(
      '/workspaces/:workspaceId/impersonate',
      {
        requirePlatformAdmin: true,
        params: AdminModel.workspaceParams,
        body: AdminModel.impersonateBody,
        response: {
          201: AdminModel.impersonateResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (
          !body.readOnly &&
          !hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })
        ) {
          return status(403, {
            error: 'platform_admin role required for read-write impersonation'
          })
        }
        const result = await createAdminImpersonationSession({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          adminUserId: user.id,
          reason: body.reason,
          readOnly: body.readOnly,
          ipAddress: extractRequestIp(request.headers, {
            trustProxyHeaders: env.TRUST_PROXY_HEADERS
          })
        })
        return result.ok
          ? status(201, { session: result.session })
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/impersonation/exchange',
      {
        requirePlatformAdmin: true,
        body: AdminModel.impersonationExchangeBody,
        response: {
          200: zImpersonationExchangeResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ body, user, set, status }) => {
        const result = await exchangeAdminImpersonationToken({
          dbClients,
          token: body.token,
          actorUserId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        const secureAttr = env.NODE_ENV === 'production' ? '; Secure' : ''
        set.headers['set-cookie'] =
          `subiza_impersonation=${encodeURIComponent(body.token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${result.maxAgeSeconds}${secureAttr}`
        return {
          ok: true,
          workspaceId: result.workspaceId,
          readOnly: result.readOnly
        }
      }
    )
    .delete(
      '/impersonation/:sessionId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.impersonationParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        const result = await revokeAdminImpersonationSession({
          dbClients,
          sessionId: params.sessionId,
          actorUserId: user.id,
          actorPlatformRole: platformRole,
          ipAddress: extractRequestIp(request.headers, {
            trustProxyHeaders: env.TRUST_PROXY_HEADERS
          })
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/users',
      {
        requirePlatformAdmin: true,
        query: AdminModel.usersQuery,
        response: {
          200: AdminModel.usersResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ query }) =>
        listAdminUsers({
          dbClients,
          search: query.search,
          platformRole: query.platformRole,
          limit: query.limit
        })
    )
    .patch(
      '/users/:userId',
      {
        requirePlatformAdmin: true,
        params: AdminModel.userParams,
        body: AdminModel.updateUserBody,
        response: {
          200: AdminModel.userResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse,
          409: AdminModel.errorResponse
        }
      },
      async ({ params, body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await updateAdminUser({
          dbClients,
          userId: params.userId,
          input: body,
          actorUserId: user.id,
          actorPlatformRole: platformRole,
          ipAddress: getIp(request.headers)
        })
        return result.ok
          ? { user: result.user }
          : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/users/:userId/revoke-sessions',
      {
        requirePlatformAdmin: true,
        params: AdminModel.userParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const result = await revokeAdminUserSessions({
          dbClients,
          userId: params.userId,
          actorUserId: user.id,
          actorPlatformRole: platformRole,
          ipAddress: extractRequestIp(request.headers, {
            trustProxyHeaders: env.TRUST_PROXY_HEADERS
          })
        })
        return result.ok ? { ok: true } : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/analytics/overview',
      {
        requirePlatformAdmin: true,
        query: AdminModel.analyticsQuery,
        response: {
          200: AdminModel.analyticsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ query }) =>
        getAdminAnalyticsOverview({
          dbClients,
          granularity: query.granularity,
          days: query.days,
          planTier: query.planTier
        })
    )
    .get(
      '/analytics/ai-economics',
      {
        requirePlatformAdmin: true,
        query: AdminModel.aiEconomicsQuery,
        response: {
          200: AdminModel.aiEconomicsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ query }) => getAdminAiEconomics({ dbClients, days: query.days })
    )
    .get(
      '/system/health',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.systemHealthResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ platformRole }) => getAdminSystemHealth({ dbClients, env, platformRole })
    )
    .post(
      '/system/jobs/:jobId/retry',
      {
        requirePlatformAdmin: true,
        params: AdminModel.jobParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return retryPgBossJob({
          dbClients,
          jobId: params.jobId,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
      }
    )
    .post(
      '/system/jobs/:jobId/cancel',
      {
        requirePlatformAdmin: true,
        params: AdminModel.jobParams,
        response: {
          200: AdminModel.okResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse,
          404: AdminModel.errorResponse
        }
      },
      async ({ params, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        return cancelPgBossJob({
          dbClients,
          jobId: params.jobId,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
      }
    )
    .get(
      '/settings',
      {
        requirePlatformAdmin: true,
        response: {
          200: AdminModel.settingsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      () => getAdminPlatformSettings({ dbClients })
    )
    .put(
      '/settings',
      {
        requirePlatformAdmin: true,
        body: AdminModel.updateSettingsBody,
        response: {
          200: zSettingsUpdateResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      async ({ body, user, platformRole, request, status }) => {
        if (!hasMinimumPlatformRole({ role: platformRole, required: 'platform_admin' })) {
          return status(403, { error: 'platform_admin role required' })
        }
        const { reason, ...flagsInput } = body
        return updateAdminPlatformSettings({
          dbClients,
          pubsub,
          input: flagsInput,
          reason,
          actorUserId: user.id,
          ipAddress: getIp(request.headers)
        })
      }
    )
    .get(
      '/audit-logs',
      {
        requirePlatformAdmin: true,
        query: AdminModel.auditLogsQuery,
        response: {
          200: AdminModel.auditLogsResponse,
          401: AdminModel.errorResponse,
          403: AdminModel.errorResponse
        }
      },
      ({ query }) =>
        listPlatformAuditLogs({
          dbClients,
          action: query.action,
          targetType: query.targetType,
          search: query.search,
          limit: query.limit
        })
    )
}

const zSettingsUpdateResponse = AdminModel.settingsResponse.pick({ flags: true })
const zImpersonationExchangeResponse = AdminModel.okResponse.extend({
  workspaceId: AdminModel.impersonateResponse.shape.session.shape.workspaceId,
  readOnly: AdminModel.impersonateBody.shape.readOnly
})
