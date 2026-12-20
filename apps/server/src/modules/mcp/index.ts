import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import { workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import { McpModel } from './model'
import {
  createMcpServer,
  deleteMcpServer,
  listMcpApprovals,
  listMcpServers,
  resolveMcpApproval,
  syncMcpServer,
  updateMcpServer
} from './service'

export function createMcpModule({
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
  const AI_REQUIRED_ERROR = 'AI features require the Starter plan or higher.'
  async function hasAiAccess(workspaceId: string): Promise<boolean> {
    const [byok, managed] = await Promise.all([
      workspaceHasFeature({ dbClients, workspaceId, env, feature: 'aiByok' }),
      workspaceHasFeature({ dbClients, workspaceId, env, feature: 'aiManaged' })
    ])
    return byok || managed
  }

  return new Elysia({ name: 'module:mcp' })
    .use(authPlugin)
    .get(
      '/api/v1/workspaces/:workspaceId/mcp/servers',
      {
        requireAuth: true,
        params: McpModel.workspaceParams,
        response: {
          200: McpModel.serversResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await listMcpServers({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/mcp/servers',
      {
        requireAuth: true,
        params: McpModel.workspaceParams,
        body: McpModel.createServerBody,
        response: {
          201: McpModel.serverResponse,
          400: McpModel.errorResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          422: McpModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await createMcpServer({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        return result.ok
          ? status(201, result.data)
          : status(result.statusCode, { error: result.error })
      }
    )
    .patch(
      '/api/v1/workspaces/:workspaceId/mcp/servers/:serverId',
      {
        requireAuth: true,
        params: McpModel.serverParams,
        body: McpModel.updateServerBody,
        response: {
          200: McpModel.serverResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          404: McpModel.errorResponse,
          422: McpModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await updateMcpServer({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          serverId: params.serverId,
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .delete(
      '/api/v1/workspaces/:workspaceId/mcp/servers/:serverId',
      {
        requireAuth: true,
        params: McpModel.serverParams,
        response: {
          200: McpModel.acceptedResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          404: McpModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await deleteMcpServer({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          serverId: params.serverId
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/mcp/servers/:serverId/sync',
      {
        requireAuth: true,
        params: McpModel.serverParams,
        response: {
          200: McpModel.serverResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          404: McpModel.errorResponse,
          502: McpModel.errorResponse
        }
      },
      async ({ params, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await syncMcpServer({
          dbClients,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          serverId: params.serverId
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .get(
      '/api/v1/workspaces/:workspaceId/mcp/approvals',
      {
        requireAuth: true,
        params: McpModel.workspaceParams,
        query: McpModel.approvalsQuery,
        response: {
          200: McpModel.approvalsResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await listMcpApprovals({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          conversationId: query.conversationId
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/mcp/approvals/:approvalId/approve',
      {
        requireAuth: true,
        params: McpModel.approvalParams,
        body: McpModel.approveBody,
        response: {
          200: McpModel.approvalResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          404: McpModel.errorResponse,
          409: McpModel.errorResponse,
          422: McpModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await resolveMcpApproval({
          dbClients,
          realtimeHub,
          jobQueue,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          userName: user.name,
          approvalId: params.approvalId,
          decision: 'approve',
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
    .post(
      '/api/v1/workspaces/:workspaceId/mcp/approvals/:approvalId/reject',
      {
        requireAuth: true,
        params: McpModel.approvalParams,
        body: McpModel.rejectBody,
        response: {
          200: McpModel.approvalResponse,
          401: McpModel.errorResponse,
          403: McpModel.errorResponse,
          404: McpModel.errorResponse,
          409: McpModel.errorResponse,
          422: McpModel.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        if (!(await hasAiAccess(params.workspaceId))) {
          return status(403, { error: AI_REQUIRED_ERROR })
        }
        const result = await resolveMcpApproval({
          dbClients,
          realtimeHub,
          jobQueue,
          keyConfig,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          userName: user.name,
          approvalId: params.approvalId,
          decision: 'reject',
          input: body
        })
        return result.ok ? result.data : status(result.statusCode, { error: result.error })
      }
    )
}
