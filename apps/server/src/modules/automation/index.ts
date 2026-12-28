import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { safeParsePublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { featureError, workspaceHasFeature } from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'
import {
  deleteAssignmentPolicy,
  deleteSavedView,
  deleteWorkspaceLabel,
  listAssignmentPolicies,
  listSavedViews,
  listWorkspaceLabels,
  upsertAssignmentPolicy,
  upsertSavedView,
  upsertWorkspaceLabel
} from './inbox-operations-service'
import { AutomationModel as M } from './model'
import {
  deleteMacro,
  deleteSlaPolicy,
  deleteWorkflow,
  listMacros,
  listSlaPolicies,
  listWorkflowRuns,
  listWorkflows,
  runMacro,
  simulateWorkflowInput,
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
  storageDriver,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  jobQueue: JobQueue
  storageDriver?: StorageDriver | undefined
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
          userId: user.id,
          env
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
          env,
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
          env,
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
          env,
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
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: params.workspaceId,
            env,
            feature: 'workflows'
          }))
        ) {
          return status(403, { error: featureError('workflows') })
        }
        return validateWorkflowInput(body)
      }
    )
    .post(
      '/:workspaceId/workflows/simulate',
      { requireAuth: true, params: M.workspaceParams, body: M.simulateWorkflowBody },
      async ({ params, body, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'agent'
        })
        if (!access) return status(403, { error: 'Forbidden' })
        if (
          !(await workspaceHasFeature({
            dbClients,
            workspaceId: params.workspaceId,
            env,
            feature: 'workflows'
          }))
        ) {
          return status(403, { error: featureError('workflows') })
        }
        return simulateWorkflowInput(body)
      }
    )
    .get(
      '/:workspaceId/workflows/:workflowId/export',
      { requireAuth: true, params: M.workflowParams },
      async ({ params, user, status }) => {
        const result = await listWorkflows({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env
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
          userId: user.id,
          env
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
          userId: user.id,
          env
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
          env,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .delete(
      '/:workspaceId/sla-policies/:slaPolicyId',
      { requireAuth: true, params: M.slaParams },
      async ({ params, user, status }) => {
        const result = await deleteSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          slaPolicyId: params.slaPolicyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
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
          env,
          slaPolicyId: params.slaPolicyId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .delete(
      '/:workspaceId/sla-policies/:slaPolicyId',
      { requireAuth: true, params: M.slaParams },
      async ({ params, user, status }) => {
        const result = await deleteSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          slaPolicyId: params.slaPolicyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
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
          env,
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
          env,
          macroId: params.macroId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { macro: result.macro }
      }
    )
    .delete(
      '/:workspaceId/macros/:macroId',
      { requireAuth: true, params: M.macroParams },
      async ({ params, user, status }) => {
        const result = await deleteMacro({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          macroId: params.macroId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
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
          storageDriver,
          env,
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
    .get(
      '/:workspaceId/assignment-policies',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listAssignmentPolicies({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policies: result.policies }
      }
    )
    .post(
      '/:workspaceId/assignment-policies',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertAssignmentPolicyBody },
      async ({ params, body, user, status }) => {
        const result = await upsertAssignmentPolicy({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .delete(
      '/:workspaceId/sla-policies/:slaPolicyId',
      { requireAuth: true, params: M.slaParams },
      async ({ params, user, status }) => {
        const result = await deleteSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          slaPolicyId: params.slaPolicyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .patch(
      '/:workspaceId/assignment-policies/:policyId',
      { requireAuth: true, params: M.assignmentPolicyParams, body: M.upsertAssignmentPolicyBody },
      async ({ params, body, user, status }) => {
        const result = await upsertAssignmentPolicy({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          policyId: params.policyId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { policy: result.policy }
      }
    )
    .delete(
      '/:workspaceId/sla-policies/:slaPolicyId',
      { requireAuth: true, params: M.slaParams },
      async ({ params, user, status }) => {
        const result = await deleteSlaPolicy({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          env,
          slaPolicyId: params.slaPolicyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .delete(
      '/:workspaceId/assignment-policies/:policyId',
      { requireAuth: true, params: M.assignmentPolicyParams },
      async ({ params, user, status }) => {
        const result = await deleteAssignmentPolicy({
          dbClients,
          env,
          workspaceId: params.workspaceId,
          userId: user.id,
          policyId: params.policyId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .get(
      '/:workspaceId/labels',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listWorkspaceLabels({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { labels: result.labels }
      }
    )
    .post(
      '/:workspaceId/labels',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertLabelBody },
      async ({ params, body, user, status }) => {
        const result = await upsertWorkspaceLabel({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { label: result.label }
      }
    )
    .patch(
      '/:workspaceId/labels/:labelId',
      { requireAuth: true, params: M.labelParams, body: M.upsertLabelBody },
      async ({ params, body, user, status }) => {
        const result = await upsertWorkspaceLabel({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          labelId: params.labelId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { label: result.label }
      }
    )
    .delete(
      '/:workspaceId/labels/:labelId',
      { requireAuth: true, params: M.labelParams },
      async ({ params, user, status }) => {
        const result = await deleteWorkspaceLabel({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          labelId: params.labelId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
    .get(
      '/:workspaceId/saved-views',
      { requireAuth: true, params: M.workspaceParams },
      async ({ params, user, status }) => {
        const result = await listSavedViews({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { views: result.views }
      }
    )
    .post(
      '/:workspaceId/saved-views',
      { requireAuth: true, params: M.workspaceParams, body: M.upsertSavedViewBody },
      async ({ params, body, user, status }) => {
        const result = await upsertSavedView({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { view: result.view }
      }
    )
    .patch(
      '/:workspaceId/saved-views/:viewId',
      { requireAuth: true, params: M.savedViewParams, body: M.upsertSavedViewBody },
      async ({ params, body, user, status }) => {
        const result = await upsertSavedView({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          viewId: params.viewId,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { view: result.view }
      }
    )
    .delete(
      '/:workspaceId/saved-views/:viewId',
      { requireAuth: true, params: M.savedViewParams },
      async ({ params, user, status }) => {
        const result = await deleteSavedView({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          viewId: params.viewId
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return { ok: true }
      }
    )
}
