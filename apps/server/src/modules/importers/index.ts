import type { KeyRingConfig } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import {
  createMigrationImportInputSchema,
  flexibleIdSchema,
  safeParsePublicId
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { JobQueue } from '../../libs/job-queue'
import { authenticateWorkspaceApiKey } from '../developer/service'
import { getMigrationImport, listMigrationImports, queueMigrationImport } from './service'

const workspaceParamsSchema = z.object({ workspaceId: flexibleIdSchema('workspace') })
const importParamsSchema = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  importId: z.string().min(1)
})

/** API-key authenticated migration import surface (Intercom/Chatwoot → Subiza). */
export function createImportersModule({
  dbClients,
  keyConfig,
  jobQueue
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  jobQueue: JobQueue
}) {
  async function authorize(workspaceId: string, authorization: string | null) {
    return authenticateWorkspaceApiKey({
      db: dbClients.appDb,
      workspaceId,
      authorization,
      scope: 'imports:manage'
    })
  }

  return new Elysia({ name: 'module:importers', prefix: '/api/v1/public/workspaces' })
    .post(
      '/:workspaceId/imports',
      { params: workspaceParamsSchema, body: createMigrationImportInputSchema },
      async ({ params, body, request, status }) => {
        if (!(await authorize(params.workspaceId, request.headers.get('authorization')))) {
          return status(401, { error: 'Invalid or insufficient API key' })
        }
        try {
          const created = await queueMigrationImport({
            dbClients,
            keyConfig,
            jobQueue,
            workspaceId: params.workspaceId,
            input: body
          })
          return status(201, created)
        } catch (error) {
          return status(422, {
            error: error instanceof Error ? error.message : 'Unable to queue migration import'
          })
        }
      }
    )
    .get(
      '/:workspaceId/imports',
      { params: workspaceParamsSchema },
      async ({ params, request, status }) => {
        if (!(await authorize(params.workspaceId, request.headers.get('authorization')))) {
          return status(401, { error: 'Invalid or insufficient API key' })
        }
        return {
          imports: await listMigrationImports({ dbClients, workspaceId: params.workspaceId })
        }
      }
    )
    .get(
      '/:workspaceId/imports/:importId',
      { params: importParamsSchema },
      async ({ params, request, status }) => {
        if (!(await authorize(params.workspaceId, request.headers.get('authorization')))) {
          return status(401, { error: 'Invalid or insufficient API key' })
        }
        const uuid = safeParsePublicId('migrationImport', params.importId) ?? params.importId
        const found = await getMigrationImport({
          dbClients,
          workspaceId: params.workspaceId,
          importId: uuid
        })
        if (!found) return status(404, { error: 'Migration import not found' })
        return found
      }
    )
}
