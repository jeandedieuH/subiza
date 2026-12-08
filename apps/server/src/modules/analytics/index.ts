import type { DbClients } from '@subiza/db'
import {
  analyticsAiHandoffResponseSchema,
  analyticsCsatQuerySchema,
  analyticsCsatResponseSchema,
  analyticsDashboardQuerySchema,
  analyticsDashboardResponseSchema,
  analyticsDimensionQuerySchema,
  analyticsDimensionResponseSchema,
  analyticsExportQuerySchema,
  analyticsLiveViewResponseSchema,
  analyticsSlaBreachQuerySchema,
  analyticsSlaBreachResponseSchema,
  flexibleIdSchema,
  toPublicId
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { createAuthPlugin } from '../../plugins/auth'
import { resolveMemberPermissions } from '../workspaces/permissions'
import { requireWorkspaceAccess } from '../workspaces/service'
import { buildDimensionalAnalyticsCsv, buildOverviewAnalyticsCsv } from './csv'
import {
  formatMetricTotals,
  getAiHandoffReport,
  getCsatReport,
  getDashboardAnalytics,
  getDimensionalAnalytics,
  getLiveAnalytics,
  getSlaBreachReport
} from './queries'
import { rollupWorkspaceAnalytics } from './rollup'

export const analyticsJobNames = {
  rollupWorkspace: 'analytics.rollup-workspace',
  rollupAll: 'analytics.rollup-all'
} as const

export { formatMetricTotals, rollupWorkspaceAnalytics }

export function createAnalyticsModule({
  dbClients,
  authPlugin
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
}) {
  const model = {
    params: z.object({ workspaceId: flexibleIdSchema('workspace') }),
    error: z.object({ error: z.string() }),
    response: analyticsDashboardResponseSchema
  }

  async function requireReportsPermission(workspaceId: string, userId: string) {
    const perms = await resolveMemberPermissions({
      db: dbClients.appDb,
      workspaceId,
      userId,
      requiredRole: 'viewer'
    })
    if (!perms?.reportsAccess) return null
    return perms
  }

  return new Elysia({
    name: 'module:analytics',
    prefix: '/api/v1/workspaces/:workspaceId/analytics'
  })
    .use(authPlugin)
    .get(
      '/dashboard',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsDashboardQuerySchema,
        response: { 200: model.response, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getDashboardAnalytics({
          dbClients,
          workspaceId: params.workspaceId,
          query
        })
      }
    )
    .get(
      '/dimensions',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsDimensionQuerySchema,
        response: { 200: analyticsDimensionResponseSchema, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getDimensionalAnalytics({
          dbClients,
          workspaceId: params.workspaceId,
          query
        })
      }
    )
    .get(
      '/live',
      {
        requireAuth: true,
        params: model.params,
        response: { 200: analyticsLiveViewResponseSchema, 401: model.error, 403: model.error }
      },
      async ({ params, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getLiveAnalytics({ dbClients, workspaceId: params.workspaceId })
      }
    )
    .get(
      '/sla-breaches',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsSlaBreachQuerySchema,
        response: { 200: analyticsSlaBreachResponseSchema, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getSlaBreachReport({
          dbClients,
          workspaceId: params.workspaceId,
          query
        })
      }
    )
    .get(
      '/csat-responses',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsCsatQuerySchema,
        response: { 200: analyticsCsatResponseSchema, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getCsatReport({
          dbClients,
          workspaceId: params.workspaceId,
          query
        })
      }
    )
    .get(
      '/ai-handoffs',
      {
        requireAuth: true,
        params: model.params,
        query: z.object({
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional()
        }),
        response: { 200: analyticsAiHandoffResponseSchema, 401: model.error, 403: model.error }
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })
        return getAiHandoffReport({
          dbClients,
          workspaceId: params.workspaceId,
          fromStr: query.from,
          toStr: query.to
        })
      }
    )
    .get(
      '/export.csv',
      {
        requireAuth: true,
        params: model.params,
        query: analyticsExportQuerySchema
      },
      async ({ params, query, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Reports access required' })

        const csvBody =
          query.report === 'overview'
            ? buildOverviewAnalyticsCsv(
                await getDashboardAnalytics({
                  dbClients,
                  workspaceId: params.workspaceId,
                  query: {
                    from: query.from,
                    to: query.to,
                    granularity: query.granularity,
                    hoursMode: query.hoursMode
                  }
                })
              )
            : buildDimensionalAnalyticsCsv(
                await getDimensionalAnalytics({
                  dbClients,
                  workspaceId: params.workspaceId,
                  query: {
                    dimensionType: query.report,
                    from: query.from,
                    to: query.to,
                    granularity: query.granularity,
                    hoursMode: query.hoursMode
                  }
                })
              )

        return new Response(csvBody, {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="subiza-analytics-${query.report}.csv"`
          }
        })
      }
    )
    .post(
      '/rollup',
      {
        requireAuth: true,
        params: model.params,
        response: {
          200: z.object({ workspaceId: z.string(), rolledUpAt: z.string() }),
          401: model.error,
          403: model.error
        }
      },
      async ({ params, user, status }) => {
        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: params.workspaceId,
          userId: user.id,
          requiredRole: 'admin'
        })
        if (!access) return status(403, { error: 'Admin role required' })
        return rollupWorkspaceAnalytics({ dbClients, workspaceId: params.workspaceId })
      }
    )
    .get(
      '/health',
      {
        requireAuth: true,
        params: model.params,
        response: {
          200: z.object({ ok: z.boolean(), exampleWorkspaceId: z.string() }),
          401: model.error,
          403: model.error
        }
      },
      async ({ params, user, status }) => {
        const perms = await requireReportsPermission(params.workspaceId, user.id)
        if (!perms) return status(403, { error: 'Workspace access required' })
        return {
          ok: true,
          exampleWorkspaceId: toPublicId('workspace', params.workspaceId)
        }
      }
    )
}
