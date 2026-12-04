import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import { docsSyncInputSchema, flexibleIdSchema, workflowSyncInputSchema } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { JobQueue } from '../../libs/job-queue'
import { authenticateWorkspaceApiKey } from '../developer/service'
import { syncDocsToKnowledge, syncWorkflowDefinitions } from './service'

const workspaceParamsSchema = z.object({ workspaceId: flexibleIdSchema('workspace') })

async function requireGitopsScope({
  dbClients,
  workspaceId,
  authorization,
  scope
}: {
  dbClients: DbClients
  workspaceId: string
  authorization: string | null
  scope: 'knowledge:write' | 'workflows:manage'
}) {
  return authenticateWorkspaceApiKey({ db: dbClients.appDb, workspaceId, authorization, scope })
}

/** API-key authenticated GitOps surface used by @subiza/cli and CI automation. */
export function createGitopsModule({
  dbClients,
  keyConfig,
  jobQueue
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue
}) {
  return new Elysia({ name: 'module:gitops', prefix: '/api/v1/public/workspaces' })
    .post(
      '/:workspaceId/docs/sync',
      { params: workspaceParamsSchema, body: docsSyncInputSchema },
      async ({ params, body, request, status }) => {
        const auth = await requireGitopsScope({
          dbClients,
          workspaceId: params.workspaceId,
          authorization: request.headers.get('authorization'),
          scope: 'knowledge:write'
        })
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        try {
          return await syncDocsToKnowledge({
            dbClients,
            keyConfig,
            jobQueue,
            workspaceId: params.workspaceId,
            input: body
          })
        } catch (error) {
          return status(422, {
            error: error instanceof Error ? error.message : 'Documentation sync failed'
          })
        }
      }
    )
    .post(
      '/:workspaceId/workflows/sync',
      { params: workspaceParamsSchema, body: workflowSyncInputSchema },
      async ({ params, body, request, status }) => {
        const auth = await requireGitopsScope({
          dbClients,
          workspaceId: params.workspaceId,
          authorization: request.headers.get('authorization'),
          scope: 'workflows:manage'
        })
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        try {
          return await syncWorkflowDefinitions({
            dbClients,
            workspaceId: params.workspaceId,
            input: body
          })
        } catch (error) {
          return status(422, {
            error: error instanceof Error ? error.message : 'Workflow sync failed'
          })
        }
      }
    )
}
