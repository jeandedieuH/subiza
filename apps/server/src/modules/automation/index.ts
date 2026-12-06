import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'
import { AutomationModel as M } from './model'
import {
  deleteWorkflow,
  listMacros,
  listSlaPolicies,
  listWorkflowRuns,
  listWorkflows,
  runMacro,
  upsertMacro,
  upsertSlaPolicy,
  upsertWorkflow,
  validateWorkflowInput
} from './service'

export function createAutomationModule({
  dbClients,
  authPlugin,
  keyConfig,
  realtimeHub,
  jobQueue,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  jobQueue: JobQueue
  env: AppEnv
}) {
  const allowlist = env.SUBIZA_SSRF_ALLOWLIST
  return new Elysia({ name: 'module:automation', prefix: '/api/v1/workspaces' })
    .use(authPlugin)
    .get(
      '/:workspaceId/workflows',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listWorkflows({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { workflows: result.workflows }
      }
    )
    .post(
      '/:workspaceId/workflows',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertWorkflowBody },
      async ({ params, body, user, status }) => {
        const result = await upsertWorkflow({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { workflow: result.workflow }
      }
    )
    .patch(
      '/:workspaceId/workflows/:workflowId',
      { requireAuth: true, params: M.workflowParams, body: M.upsertWorkflowBody },
      async ({ params, body, user, status }) => {
        const result = await upsertWorkflow({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          workflowId: safeParsePublicId('workflow', params.workflowId) ?? params.workflowId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { workflow: result.workflow }
      }
    )
    .delete(
      '/:workspaceId/workflows/:workflowId',
      { requireAuth: true, params: M.workflowParams },
      async ({ params, user, status }) => {
        const result = await deleteWorkflow({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          workflowId: safeParsePublicId('workflow', params.workflowId) ?? params.workflowId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .post(
      '/:workspaceId/workflows/validate',
      { requireAuth: true, params: M.workspaceParams, body: M.validateWorkflowBody },
      async ({ params, body, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'agent'
        })
        if (!access) return status(403, { error: 'Forbidden' })
        return validateWorkflowInput(body)
      }
    )
    .get(
      '/:workspaceId/workflows/:workflowId/export',
      { requireAuth: true, params: M.workflowParams },
      async ({ params, user, status }) => {
        const result = await listWorkflows({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        const workflowUuid = safeParsePublicId('workflow', params.workflowId) ?? params.workflowId
        const workflow = result.workflows.find(
          (row) =>
            row.id === params.workflowId || safeParsePublicId('workflow', row.id) === workflowUuid
        )
        if (!workflow) return status(404, { error: 'Workflow not found' })
        return { yamlSource: workflow.yamlSource }
      }
    )
    .get(
      '/:workspaceId/workflow-runs',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listWorkflowRuns({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { runs: result.runs }
      }
    )
    .get(
      '/:workspaceId/sla-policies',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listSlaPolicies({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policies: result.policies }
      }
    )
    .post(
      '/:workspaceId/sla-policies',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertSlaBody },
      async ({ params, body, user, status }) => {
        const result = await upsertSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .patch(
      '/:workspaceId/sla-policies/:slaPolicyId',
      { requireAuth: true, params: M.slaParams, body: M.upsertSlaBody },
      async ({ params, body, user, status }) => {
        const result = await upsertSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          slaPolicyId: params.slaPolicyId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .get(
      '/:workspaceId/macros',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listMacros({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { macros: result.macros }
      }
    )
    .post(
      '/:workspaceId/macros',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertMacroBody },
      async ({ params, body, user, status }) => {
        const result = await upsertMacro({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { macro: result.macro }
      }
    )
    .patch(
      '/:workspaceId/macros/:macroId',
      { requireAuth: true, params: M.macroParams, body: M.upsertMacroBody },
      async ({ params, body, user, status }) => {
        const result = await upsertMacro({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          macroId: params.macroId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { macro: result.macro }
      }
    )
    .post(
      '/:workspaceId/macros/:macroId/run',
      { requireAuth: true, params: M.macroParams, body: M.runMacroBody },
      async ({ params, body, user, status }) => {
        const conversationId =
          safeParsePublicId('conversation', body.conversationId) ?? body.conversationId
        const result = await runMacro({
          dbClients,
          realtimeHub,
          jobQueue,
          keyConfig,
          allowlist,
          workspaceId: params.workspaceId,
          userId: user.id,
          macroId: params.macroId,
          conversationId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
}
