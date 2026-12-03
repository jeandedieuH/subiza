import type { SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { hasHelpCenterCustomDomain, renderHelpCenter } from './service'

function response(result: Awaited<ReturnType<typeof renderHelpCenter>>): Response {
  if (result.status === 304)
    return new Response(null, { status: 304, headers: { etag: result.etag ?? '' } })
  return new Response(result.body, {
    status: result.status,
    headers: {
      'content-type': result.contentType ?? 'text/html; charset=utf-8',
      ...(result.etag ? { etag: result.etag } : {}),
      'cache-control': 'public, max-age=5, stale-while-revalidate=30'
    }
  })
}

export function createHelpCenterModule({
  dbClients,
  auth
}: {
  dbClients: DbClients
  auth: SubizaAuth
}) {
  return new Elysia({ name: 'module:help-center' })
    .get(
      '/api/v1/internal/help-center-domain/ask',
      { query: z.object({ domain: z.string().min(1).max(253) }) },
      async ({ query, status }) => {
        const domain = query.domain.trim().toLowerCase()
        const allowed = await hasHelpCenterCustomDomain({ dbClients, domain })
        return allowed ? status(200, '') : status(403, '')
      }
    )
    .get('/help/:workspaceSlug', async ({ params, request }) =>
      response(
        await renderHelpCenter({ auth, dbClients, request, workspaceKey: params.workspaceSlug })
      )
    )
    .get('/help/:workspaceSlug/*', async ({ params, request }) =>
      response(
        await renderHelpCenter({ auth, dbClients, request, workspaceKey: params.workspaceSlug })
      )
    )
}
