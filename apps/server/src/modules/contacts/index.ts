import type { DbClients } from '@subiza/db'
import { csvColumnMappingSchema } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { requireWorkspaceAccess } from '../workspaces/service'
import { getContactImportJobStatus, queueContactCsvImport } from './csv-import'
import { ContactModel as M } from './model'
import {
  createContact,
  createContactNote,
  deleteContact,
  deleteContactNote,
  deleteCustomAttribute,
  deleteSavedSegment,
  exportContactsCsv,
  getWorkspaceContactDetail,
  listContactConversations,
  listContactNotes,
  listCustomAttributes,
  listSavedSegments,
  listWorkspaceContacts,
  mergeContactsManual,
  setContactBlocked,
  updateContact,
  upsertCustomAttribute,
  upsertSavedSegment
} from './service'

export interface CreateContactsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  jobQueue: JobQueue
  storageDriver: StorageDriver
  realtimeHub?: RealtimeHub | undefined
}

export function createContactsModule({
  dbClients,
  authPlugin,
  jobQueue,
  storageDriver,
  realtimeHub
}: CreateContactsModuleInput) {
  return (
    new Elysia({ name: 'module:contacts', prefix: '/api/v1/workspaces/:workspaceId' })
      .use(authPlugin)

      /* --------------------------------- Contacts --------------------------------- */
      .get(
        '/contacts',
        {
          requireAuth: true,
          params: M.workspaceParams,
          query: M.listQuery,
          response: {
            200: M.listResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, query, user, status }) => {
          const result = await listWorkspaceContacts({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            search: query.search,
            segmentId: query.segmentId,
            companyId: query.companyId,
            blocked: query.blocked,
            includeAnonymous: query.includeAnonymous,
            limit: query.limit,
            cursor: query.cursor
          })
          if (!result.ok) return status(result.statusCode, { error: result.error })
          return result.data
        }
      )
      .post(
        '/contacts',
        {
          requireAuth: true,
          params: M.workspaceParams,
          body: M.createBody,
          response: {
            201: M.contactResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await createContact({
            dbClients,
            jobQueue,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return status(201, result.data)
        }
      )
      .get(
        '/contacts/export',
        {
          requireAuth: true,
          params: M.workspaceParams,
          query: M.exportQuery,
          response: {
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, query, user, status, set }) => {
          const result = await exportContactsCsv({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            includeAnonymous: query.includeAnonymous
          })
          if (!result.ok) return status(result.statusCode as 403, { error: result.error })
          set.headers['content-type'] = 'text/csv; charset=utf-8'
          set.headers['content-disposition'] = 'attachment; filename="contacts-export.csv"'
          return result.data.csv
        }
      )
      .post(
        '/contacts/import',
        {
          requireAuth: true,
          params: M.workspaceParams,
          body: z.object({
            file: z.instanceof(File),
            mapping: z.string().min(2).max(4000)
          }),
          response: {
            202: M.importResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const access = await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'agent'
          })
          if (!access) return status(403, { error: 'Forbidden' })

          let mappingPayload: unknown
          try {
            mappingPayload = JSON.parse(body.mapping)
          } catch {
            return status(400, { error: 'Column mapping must be valid JSON' })
          }
          const mappingParse = csvColumnMappingSchema.safeParse(mappingPayload)
          if (!mappingParse.success) {
            return status(400, { error: 'Invalid column mapping payload' })
          }

          const csvText = await body.file.text()
          if (csvText.length > 20_000_000) {
            return status(400, { error: 'CSV file exceeds the 20MB import limit' })
          }

          const result = await queueContactCsvImport({
            dbClients,
            jobQueue,
            storageDriver,
            workspaceId: params.workspaceId,
            userId: user.id,
            csvText,
            mapping: mappingParse.data
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return status(202, { jobId: result.jobId, status: 'pending' })
        }
      )
      .get(
        '/contacts/import/:jobId',
        {
          requireAuth: true,
          params: M.importJobParams,
          response: {
            200: M.importStatusResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await getContactImportJobStatus({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            jobId: params.jobId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return result.data
        }
      )
      .post(
        '/contacts/merge',
        {
          requireAuth: true,
          params: M.workspaceParams,
          body: M.mergeBody,
          response: {
            200: M.mergeResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse,
            409: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await mergeContactsManual({
            dbClients,
            realtimeHub,
            workspaceId: params.workspaceId,
            userId: user.id,
            sourceContactId: normalizeContactId(body.sourceContactId),
            targetContactId: normalizeContactId(body.targetContactId)
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return result.data
        }
      )
      .get(
        '/contacts/:contactId',
        {
          requireAuth: true,
          params: M.contactParams,
          response: {
            200: M.detailResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await getWorkspaceContactDetail({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId
          })
          if (!result.ok) return status(result.statusCode, { error: result.error })
          return result.data
        }
      )
      .patch(
        '/contacts/:contactId',
        {
          requireAuth: true,
          params: M.contactParams,
          body: M.updateBody,
          response: {
            200: M.contactResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await updateContact({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return result.data
        }
      )
      .delete(
        '/contacts/:contactId',
        {
          requireAuth: true,
          params: M.contactParams,
          response: {
            200: M.okResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await deleteContact({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return { ok: true as const }
        }
      )
      .post(
        '/contacts/:contactId/block',
        {
          requireAuth: true,
          params: M.contactParams,
          body: M.blockBody,
          response: {
            200: M.contactResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await setContactBlocked({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId,
            blocked: true,
            reason: body.reason
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return result.data
        }
      )
      .post(
        '/contacts/:contactId/unblock',
        {
          requireAuth: true,
          params: M.contactParams,
          response: {
            200: M.contactResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await setContactBlocked({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId,
            blocked: false
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return result.data
        }
      )
      .get(
        '/contacts/:contactId/conversations',
        {
          requireAuth: true,
          params: M.contactParams,
          response: {
            200: M.conversationsResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await listContactConversations({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return result.data
        }
      )

      /* --------------------------------- Notes ------------------------------------ */
      .get(
        '/contacts/:contactId/notes',
        {
          requireAuth: true,
          params: M.contactParams,
          response: {
            200: M.notesResponse,
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await listContactNotes({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId
          })
          if (!result.ok) return status(result.statusCode as 403, { error: result.error })
          return result.data
        }
      )
      .post(
        '/contacts/:contactId/notes',
        {
          requireAuth: true,
          params: M.contactParams,
          body: M.createNoteBody,
          response: {
            201: M.noteResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await createContactNote({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId,
            bodyMarkdown: body.bodyMarkdown
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return status(201, result.data)
        }
      )
      .delete(
        '/contacts/:contactId/notes/:noteId',
        {
          requireAuth: true,
          params: M.noteParams,
          response: {
            200: M.okResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await deleteContactNote({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            contactId: params.contactId,
            noteId: params.noteId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return { ok: true as const }
        }
      )

      /* ---------------------------- Custom attributes ----------------------------- */
      .get(
        '/custom-attributes',
        {
          requireAuth: true,
          params: M.workspaceParams,
          response: {
            200: M.attributesResponse,
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await listCustomAttributes({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id
          })
          if (!result.ok) return status(result.statusCode as 403, { error: result.error })
          return result.data
        }
      )
      .post(
        '/custom-attributes',
        {
          requireAuth: true,
          params: M.workspaceParams,
          body: M.upsertAttributeBody,
          response: {
            201: M.attributeResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            409: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await upsertCustomAttribute({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return status(201, result.data)
        }
      )
      .patch(
        '/custom-attributes/:attributeId',
        {
          requireAuth: true,
          params: M.attributeParams,
          body: M.upsertAttributeBody,
          response: {
            200: M.attributeResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await upsertCustomAttribute({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            attributeId: params.attributeId,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return result.data
        }
      )
      .delete(
        '/custom-attributes/:attributeId',
        {
          requireAuth: true,
          params: M.attributeParams,
          response: {
            200: M.okResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await deleteCustomAttribute({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            attributeId: params.attributeId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return { ok: true as const }
        }
      )

      /* --------------------------------- Segments --------------------------------- */
      .get(
        '/segments',
        {
          requireAuth: true,
          params: M.workspaceParams,
          query: z.object({
            scope: z.enum(['contact', 'company']).optional()
          }),
          response: {
            200: M.segmentsResponse,
            401: M.errorResponse,
            403: M.errorResponse
          }
        },
        async ({ params, query, user, status }) => {
          const result = await listSavedSegments({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            scope: query.scope
          })
          if (!result.ok) return status(result.statusCode as 403, { error: result.error })
          return result.data
        }
      )
      .post(
        '/segments',
        {
          requireAuth: true,
          params: M.workspaceParams,
          body: M.upsertSegmentBody,
          response: {
            201: M.segmentResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            409: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await upsertSavedSegment({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return status(201, result.data)
        }
      )
      .patch(
        '/segments/:segmentId',
        {
          requireAuth: true,
          params: M.segmentParams,
          body: M.upsertSegmentBody,
          response: {
            200: M.segmentResponse,
            400: M.errorResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, body, user, status }) => {
          const result = await upsertSavedSegment({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            segmentId: params.segmentId,
            input: body
          })
          if (!result.ok) return status(result.statusCode as 400, { error: result.error })
          return result.data
        }
      )
      .delete(
        '/segments/:segmentId',
        {
          requireAuth: true,
          params: M.segmentParams,
          response: {
            200: M.okResponse,
            401: M.errorResponse,
            403: M.errorResponse,
            404: M.errorResponse
          }
        },
        async ({ params, user, status }) => {
          const result = await deleteSavedSegment({
            dbClients,
            workspaceId: params.workspaceId,
            userId: user.id,
            segmentId: params.segmentId
          })
          if (!result.ok) return status(result.statusCode as 404, { error: result.error })
          return { ok: true as const }
        }
      )
  )
}

function normalizeContactId(value: string): string {
  const trimmed = value.trim()
  const prefixed = /^cnt_([0-9a-f-]{36})$/i.exec(trimmed)
  return (prefixed?.[1] ?? trimmed).toLowerCase()
}
