import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'
import { AiModel } from './model'
import {
  createCopilotDraft,
  getAiConfiguration,
  listAiUsage,
  queueAiTurn,
  upsertAiAgent,
  upsertWorkspaceAiConfiguration
} from './service'

export function createAiModule({
  dbClients,
  authPlugin,
  realtimeHub,
  jobQueue,
  keyConfig,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  realtimeHub: RealtimeHub
  jobQueue: JobQueue | null
  keyConfig: KeyRingConfig
  env: AppEnv
}) {
  const requireAiAccess = async (workspaceId: string) =>
    (await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'aiByok' })) ||
    (await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'aiManaged' }))

  return new Elysia({ name: 'module:ai' })
    .use(authPlugin)
    .get(
      '/api/v1/workspaces/:workspaceId/ai/config',
      {
        requireAuth: true,
        params: AiModel.workspaceParams,
        response: {
          200: AiModel.configResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getAiConfiguration({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .put(
      '/api/v1/workspaces/:workspaceId/ai/config',
      {
        requireAuth: true,
        params: AiModel.workspaceParams,
        body: AiModel.upsertWorkspaceConfigBody,
        response: {
          200: AiModel.workspaceConfigResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireAiAccess(params.workspaceId)))
          return status(403, { error: featureError('aiManaged') })
        const result = await upsertWorkspaceAiConfiguration({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .put(
      '/api/v1/workspaces/:workspaceId/ai/agent',
      {
        requireAuth: true,
        params: AiModel.workspaceParams,
        body: AiModel.upsertAgentBody,
        response: {
          200: AiModel.agentResponse,
          400: AiModel.errorResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireAiAccess(params.workspaceId)))
          return status(403, { error: featureError('aiManaged') })
        const result = await upsertAiAgent({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/ai/usage',
      {
        requireAuth: true,
        params: AiModel.workspaceParams,
        query: AiModel.usageQuery,
        response: {
          200: AiModel.usageResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listAiUsage({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          conversationId: query.conversationId,
          limit: query.limit
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/ai/conversations/:conversationId/copilot',
      {
        requireAuth: true,
        params: AiModel.conversationParams,
        body: AiModel.copilotBody,
        response: {
          200: AiModel.copilotResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse,
          404: AiModel.errorResponse,
          422: AiModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await requireAiAccess(params.workspaceId)))
          return status(403, { error: featureError('aiManaged') })
        const result = await createCopilotDraft({
          dbClients,
          realtimeHub,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          conversationId: params.conversationId,
          userId: user.id,
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/ai/conversations/:conversationId/run',
      {
        requireAuth: true,
        params: AiModel.conversationParams,
        body: AiModel.runBody,
        response: {
          202: AiModel.acceptedResponse,
          401: AiModel.errorResponse,
          403: AiModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'agent'
        })
        if (!access) return status(403, { error: 'Agent role required' })
        if (!(await requireAiAccess(params.workspaceId)))
          return status(403, { error: featureError('aiManaged') })
        await queueAiTurn({
          jobQueue,
          dbClients,
          workspaceId: params.workspaceId,
          conversationId: params.conversationId,
          ...(body.aiAgentId ? { aiAgentId: body.aiAgentId } : {}),
          immediate: true
        })
        return status(202, { ok: true, status: 'queued' })
      }
    )
}
