import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { JobQueue } from '../../libs/job-queue'
import type { createAuthPlugin } from '../../plugins/auth'
import { CompanyModel as M } from './model'
import {
  associateContactWithCompanyDomain,
  autoAssociateCompanyContacts,
  createCompany,
  deleteCompany,
  getCompanyDetail,
  listCompanies,
  updateCompany
} from './service'

export function createCompaniesModule({
  dbClients,
  authPlugin,
  jobQueue
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  jobQueue: JobQueue
}) {
  return new Elysia({
    name: 'module:companies',
    prefix: '/api/v1/workspaces/:workspaceId/companies'
  })
    .use(authPlugin)
    .get(
      '/',
      {
        requireAuth: true,
        params: M.workspaceParams,
        query: M.listQuery,
        response: {
          200: M.listResponse,
          401: M.errorResponse,
          403: M.errorResponse
        }
      },
      async ({ params, query, user, status }) => {
        const result = await listCompanies({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          search: query.search,
          segmentId: query.segmentId,
          limit: query.limit,
          cursor: query.cursor
        })
        if (!result.ok) return status(result.statusCode as 403, { error: result.error })
        return result.data
      }
    )
    .post(
      '/',
      {
        requireAuth: true,
        params: M.workspaceParams,
        body: M.createBody,
        response: {
          201: M.companyResponse,
          400: M.errorResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          409: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await createCompany({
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
      '/:companyId',
      {
        requireAuth: true,
        params: M.companyParams,
        response: {
          200: M.detailResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await getCompanyDetail({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          companyId: params.companyId
        })
        if (!result.ok) return status(result.statusCode as 404, { error: result.error })
        return result.data
      }
    )
    .patch(
      '/:companyId',
      {
        requireAuth: true,
        params: M.companyParams,
        body: M.updateBody,
        response: {
          200: M.companyResponse,
          400: M.errorResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse,
          409: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await updateCompany({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          companyId: params.companyId,
          input: body
        })
        if (!result.ok) return status(result.statusCode as 400, { error: result.error })
        return result.data
      }
    )
    .delete(
      '/:companyId',
      {
        requireAuth: true,
        params: M.companyParams,
        response: {
          200: M.okResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await deleteCompany({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          companyId: params.companyId
        })
        if (!result.ok) return status(result.statusCode as 404, { error: result.error })
        return { ok: true as const }
      }
    )
    .post(
      '/:companyId/auto-associate',
      {
        requireAuth: true,
        params: M.companyParams,
        response: {
          200: z.object({ linkedCount: z.number().int().nonnegative() }),
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, user, status }) => {
        const result = await autoAssociateCompanyContacts({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          companyId: params.companyId
        })
        if (!result.ok) return status(result.statusCode as 404, { error: result.error })
        return result.data
      }
    )
    .post(
      '/:companyId/associate-contact',
      {
        requireAuth: true,
        params: M.companyParams,
        body: M.domainMatchBody,
        response: {
          200: M.associateContactResponse,
          401: M.errorResponse,
          403: M.errorResponse,
          404: M.errorResponse
        }
      },
      async ({ params, body, user, status }) => {
        const result = await associateContactWithCompanyDomain({
          dbClients,
          workspaceId: params.workspaceId,
          userId: user.id,
          companyId: params.companyId,
          contactId: body.contactId
        })
        if (!result.ok) return status(result.statusCode as 404, { error: result.error })
        return { contact: result.data.contact }
      }
    )
}
