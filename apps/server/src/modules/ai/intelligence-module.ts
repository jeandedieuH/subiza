import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  approveAiKbSuggestionInputSchema,
  assignAiAgentInputSchema,
  createCopilotThreadInputSchema,
  editorAssistInputSchema,
  flexibleIdSchema,
  sendCopilotMessageInputSchema,
  translateInputSchema,
  upsertAiAgentBindingsInputSchema,
  upsertAiAgentInputSchema,
  upsertAiMonitorInputSchema
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import {
  assignConversationToAiAgent,
  createAiAgent,
  deleteAiAgentById,
  listAiAgents,
  replaceAiAgentBindings,
  updateAiAgentById
} from './assistants'
import {
  assistEditor,
  createCopilotThread,
  listCopilotMessages,
  listCopilotThreads,
  sendCopilotMessage,
  suggestConversationTriage,
  translateMessageOrText
} from './copilot'
import {
  approveAiKbSuggestion,
  dismissAiKbSuggestion,
  listAiKbSuggestions,
  mineFaqGapsForWorkspace
} from './kb-suggestions'
import {
  backfillMonitorLast7Days,
  createAiMonitor,
  deleteAiMonitor,
  getMonitorMatchesWithTrends,
  listAiMonitors,
  updateAiMonitor
} from './monitors'

const workspaceParams = z.object({
  workspaceId: flexibleIdSchema('workspace')
})

const agentParams = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  agentId: flexibleIdSchema('aiAgent')
})

const conversationParams = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  conversationId: flexibleIdSchema('conversation')
})

const threadParams = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  threadId: flexibleIdSchema('copilotThread')
})

const monitorParams = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  monitorId: flexibleIdSchema('aiMonitor')
})

const suggestionParams = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  suggestionId: flexibleIdSchema('aiKbSuggestion')
})

export function createAiIntelligenceModule({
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

  return (
    new Elysia({ name: 'module:ai-intelligence' })
      .use(authPlugin)
      // Multi-assistant CRUD + channel bindings + assignment
      .get(
        '/api/v1/workspaces/:workspaceId/ai/agents',
        { requireAuth: true, params: workspaceParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await listAiAgents({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/agents',
        { requireAuth: true, params: workspaceParams, body: upsertAiAgentInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await createAiAgent({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          return res.ok ? status(201, res.data) : status(res.statusCode, { error: res.error })
        }
      )
      .patch(
        '/api/v1/workspaces/:workspaceId/ai/agents/:agentId',
        { requireAuth: true, params: agentParams, body: upsertAiAgentInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await updateAiAgentById({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            agentId: params.agentId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .delete(
        '/api/v1/workspaces/:workspaceId/ai/agents/:agentId',
        { requireAuth: true, params: agentParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await deleteAiAgentById({
            dbClients,
            workspaceId: params.workspaceId,
            agentId: params.agentId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .put(
        '/api/v1/workspaces/:workspaceId/ai/agents/:agentId/bindings',
        { requireAuth: true, params: agentParams, body: upsertAiAgentBindingsInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await replaceAiAgentBindings({
            dbClients,
            workspaceId: params.workspaceId,
            agentId: params.agentId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/conversations/:conversationId/assign',
        { requireAuth: true, params: conversationParams, body: assignAiAgentInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await assignConversationToAiAgent({
            dbClients,
            realtimeHub,
            jobQueue,
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            userId: user.id,
            userName: user.name,
            aiAgentId: body.aiAgentId
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      // Conversational Copilot
      .get(
        '/api/v1/workspaces/:workspaceId/ai/copilot/threads',
        {
          requireAuth: true,
          params: workspaceParams,
          query: z.object({ conversationId: z.string().optional() })
        },
        async ({ params, query, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await listCopilotThreads({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            conversationId: query.conversationId
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/copilot/threads',
        { requireAuth: true, params: workspaceParams, body: createCopilotThreadInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await createCopilotThread({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          return res.ok ? status(201, res.data) : status(res.statusCode, { error: res.error })
        }
      )
      .get(
        '/api/v1/workspaces/:workspaceId/ai/copilot/threads/:threadId/messages',
        { requireAuth: true, params: threadParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await listCopilotMessages({
            dbClients,
            workspaceId: params.workspaceId,
            threadId: params.threadId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/copilot/threads/:threadId/messages',
        { requireAuth: true, params: threadParams, body: sendCopilotMessageInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await sendCopilotMessage({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            threadId: params.threadId,
            userId: user.id,
            input: body
          })
          return res.ok ? status(201, res.data) : status(res.statusCode, { error: res.error })
        }
      )
      // Editor AI, Translation & Triage
      .post(
        '/api/v1/workspaces/:workspaceId/ai/editor-assist',
        { requireAuth: true, params: workspaceParams, body: editorAssistInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await assistEditor({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/translate',
        { requireAuth: true, params: workspaceParams, body: translateInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await translateMessageOrText({
            dbClients,
            realtimeHub,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/conversations/:conversationId/triage',
        { requireAuth: true, params: conversationParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await suggestConversationTriage({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            conversationId: params.conversationId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      // Semantic Monitors
      .get(
        '/api/v1/workspaces/:workspaceId/ai/monitors',
        { requireAuth: true, params: workspaceParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await listAiMonitors({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/monitors',
        { requireAuth: true, params: workspaceParams, body: upsertAiMonitorInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await createAiMonitor({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          return res.ok ? status(201, res.data) : status(res.statusCode, { error: res.error })
        }
      )
      .patch(
        '/api/v1/workspaces/:workspaceId/ai/monitors/:monitorId',
        { requireAuth: true, params: monitorParams, body: upsertAiMonitorInputSchema },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await updateAiMonitor({
            dbClients,
            workspaceId: params.workspaceId,
            monitorId: params.monitorId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .delete(
        '/api/v1/workspaces/:workspaceId/ai/monitors/:monitorId',
        { requireAuth: true, params: monitorParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await deleteAiMonitor({
            dbClients,
            workspaceId: params.workspaceId,
            monitorId: params.monitorId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/monitors/:monitorId/backfill',
        { requireAuth: true, params: monitorParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await backfillMonitorLast7Days({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            monitorId: params.monitorId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .get(
        '/api/v1/workspaces/:workspaceId/ai/monitors/:monitorId/matches',
        {
          requireAuth: true,
          params: monitorParams,
          query: z.object({ granularity: z.enum(['hour', 'day']).optional() })
        },
        async ({ params, query, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await getMonitorMatchesWithTrends({
            dbClients,
            workspaceId: params.workspaceId,
            monitorId: params.monitorId,
            userId: user.id,
            granularity: query.granularity
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      // FAQ & Content Gap Suggestions
      .get(
        '/api/v1/workspaces/:workspaceId/ai/kb-suggestions',
        {
          requireAuth: true,
          params: workspaceParams,
          query: z.object({ status: z.enum(['pending', 'approved', 'dismissed']).optional() })
        },
        async ({ params, query, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await listAiKbSuggestions({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            status: query.status
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/kb-suggestions/mine',
        { requireAuth: true, params: workspaceParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await mineFaqGapsForWorkspace({
            dbClients,
            keyConfig,
            env,
            workspaceId: params.workspaceId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/kb-suggestions/:suggestionId/approve',
        {
          requireAuth: true,
          params: suggestionParams,
          body: approveAiKbSuggestionInputSchema
        },
        async ({ params, body, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await approveAiKbSuggestion({
            dbClients,
            jobQueue,
            workspaceId: params.workspaceId,
            suggestionId: params.suggestionId,
            userId: user.id,
            input: body
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
      .post(
        '/api/v1/workspaces/:workspaceId/ai/kb-suggestions/:suggestionId/dismiss',
        { requireAuth: true, params: suggestionParams },
        async ({ params, user, status }) => {
          if (!(await hasAiAccess(params.workspaceId)))
            return status(403, { error: AI_REQUIRED_ERROR })
          const res = await dismissAiKbSuggestion({
            dbClients,
            workspaceId: params.workspaceId,
            suggestionId: params.suggestionId,
            userId: user.id
          })
          return res.ok ? res.data : status(res.statusCode, { error: res.error })
        }
      )
  )
}
