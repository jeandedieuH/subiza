import type { SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'
import { z } from 'zod'
import {
  hasHelpCenterCustomDomain,
  renderHelpCenter,
  searchPublicHelpCenter,
  submitPublicArticleFeedback
} from './service'

function isInternalAskRequest(request: Request, clientIp?: string | null): boolean {
  if (
    request.headers.has('x-forwarded-for') ||
    request.headers.has('forwarded') ||
    request.headers.has('cf-connecting-ip') ||
    request.headers.has('x-real-ip')
  ) {
    return false
  }
  const normalizedIp = clientIp?.replace(/^::ffff:/, '').toLowerCase()
  if (normalizedIp) {
    if (
      normalizedIp === '::1' ||
      normalizedIp.startsWith('127.') ||
      normalizedIp.startsWith('10.') ||
      normalizedIp.startsWith('192.168.') ||
      normalizedIp.startsWith('fc') ||
      normalizedIp.startsWith('fd') ||
      normalizedIp.startsWith('fe80:')
    ) {
      return true
    }
    if (normalizedIp.startsWith('172.')) {
      const secondOctet = Number(normalizedIp.split('.')[1])
      if (secondOctet >= 16 && secondOctet <= 31) return true
    }
    return false
  }
  const hostname = new URL(request.url).hostname.toLowerCase()
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

function response(result: Awaited<ReturnType<typeof renderHelpCenter>>): Response {
  const headers: Record<string, string> = {
    'cache-control': result.cacheControl ?? 'public, max-age=5, stale-while-revalidate=30',
    ...(result.etag ? { etag: result.etag } : {}),
    ...(result.vary ? { vary: result.vary } : {})
  }
  if (result.status === 304) return new Response(null, { status: 304, headers })
  return new Response(result.body, {
    status: result.status,
    headers: {
      'content-type': result.contentType ?? 'text/html; charset=utf-8',
      ...headers
    }
  })
}

export function createHelpCenterModule({
  dbClients,
  auth,
  env
}: {
  dbClients: DbClients
  auth: SubizaAuth
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
}) {
  return new Elysia({ name: 'module:help-center' })
    .get(
      '/api/v1/internal/help-center-domain/ask',
      { query: z.object({ domain: z.string().min(1).max(253) }) },
      async ({ query, request, server, status }) => {
        const clientIp = server?.requestIP?.(request)?.address ?? null
        if (!isInternalAskRequest(request, clientIp)) return status(403, '')
        const domain = query.domain.trim().toLowerCase()
        const allowed = await hasHelpCenterCustomDomain({ dbClients, env, domain })
        return allowed ? status(200, '') : status(403, '')
      }
    )
    .get(
      '/api/v1/public/help-center/search',
      {
        query: z.object({
          workspace: z.string().min(1),
          q: z.string().trim().min(1).max(200),
          locale: z.string().optional()
        })
      },
      async ({ query }) => ({
        results: await searchPublicHelpCenter({
          dbClients,
          env,
          workspaceKey: query.workspace,
          query: query.q,
          locale: query.locale
        })
      })
    )
    .get('/help/:workspaceSlug', async ({ params, request }) =>
      response(
        await renderHelpCenter({
          auth,
          dbClients,
          env,
          request,
          workspaceKey: params.workspaceSlug
        })
      )
    )
    .post('/help/:workspaceSlug/articles/:articleSlug/feedback', async ({ params, request }) => {
      const form = await request.formData().catch(() => null)
      const helpful = form?.get('helpful') === 'true'
      const ok = await submitPublicArticleFeedback({
        dbClients,
        env,
        workspaceSlug: params.workspaceSlug,
        articleSlug: params.articleSlug,
        helpful,
        comment: typeof form?.get('comment') === 'string' ? String(form.get('comment')) : undefined
      })
      return new Response(null, {
        status: ok ? 303 : 404,
        headers: { location: `/help/${params.workspaceSlug}/articles/${params.articleSlug}` }
      })
    })
    .get('/help/:workspaceSlug/*', async ({ params, request }) =>
      response(
        await renderHelpCenter({
          auth,
          dbClients,
          env,
          request,
          workspaceKey: params.workspaceSlug
        })
      )
    )
}
