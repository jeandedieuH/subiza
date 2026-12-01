import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import type { createAuthPlugin } from '../../plugins/auth'
import { ContactModel } from './model'
import { getWorkspaceContactDetail, listWorkspaceContacts } from './service'

export interface CreateContactsModuleInput {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
}

export function createContactsModule({ dbClients, authPlugin }: CreateContactsModuleInput) {
  return new Elysia({ name: 'module:contacts', prefix: '/api/v1/workspaces/:workspaceId/contacts' })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: ContactModel.workspaceParams,
        query: ContactModel.listQuery,
        response: {
          200: ContactModel.listResponse,
          401: ContactModel.errorResponse,
          403: ContactModel.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listWorkspaceContacts({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          search: query.search,
          limit: query.limit
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return result.data
      }
    )
    .get(
      '/:contactId',
      {
        requireAuth: true,
        params: ContactModel.contactParams,
        response: {
          200: ContactModel.detailResponse,
          401: ContactModel.errorResponse,
          403: ContactModel.errorResponse,
          404: ContactModel.errorResponse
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
}
