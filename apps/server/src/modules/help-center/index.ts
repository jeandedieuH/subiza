import type { SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { widgetHelpArticleFeedbackSchema } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import {
  consumePortalMagicLink,
  renderPortalLoginPage,
  requestPortalMagicLink,
  revokePortalSession
} from './portal-auth'
import {
  getPublicHelpArticle,
  hasHelpCenterCustomDomain,
  listPublicHelpArticles,
  renderHelpCenter,
  resolvePortalContext,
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
  env: AppEnv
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
      '/api/v1/public/help-center/articles',
      {
        query: z.object({
          workspace: z.string().min(1),
          locale: z.string().optional(),
          limit: z.coerce.number().int().min(1).max(20).optional()
        })
      },
      async ({ query }) =>
        listPublicHelpArticles({
          dbClients,
          env,
          workspaceKey: query.workspace,
          locale: query.locale,
          limit: query.limit
        })
    )
    .get(
      '/api/v1/public/help-center/articles/:articleSlug',
      {
        params: z.object({
          articleSlug: z.string().min(1)
        }),
        query: z.object({
          workspace: z.string().min(1),
          locale: z.string().optional()
        })
      },
      async ({ params, query, status }) => {
        const article = await getPublicHelpArticle({
          dbClients,
          env,
          workspaceKey: query.workspace,
          slug: params.articleSlug,
          locale: query.locale
        })
        if (!article) return status(404, { error: 'Article not found' })
        return { article }
      }
    )
    .post(
      '/api/v1/public/help-center/articles/:articleSlug/feedback',
      {
        params: z.object({
          articleSlug: z.string().min(1)
        }),
        body: widgetHelpArticleFeedbackSchema
      },
      async ({ params, body, status }) => {
        const ok = await submitPublicArticleFeedback({
          dbClients,
          env,
          workspaceSlug: body.workspace,
          articleSlug: params.articleSlug,
          helpful: body.helpful,
          comment: body.comment
        })
        if (!ok) return status(404, { error: 'Article not found' })
        return { ok: true }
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
        auth,
        request,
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
    .post('/help/:workspaceSlug/portal-auth/request', async ({ params, request }) => {
      const context = await resolvePortalContext(dbClients, params.workspaceSlug, false)
      if (!context) return new Response('Portal not found', { status: 404 })
      const form = await request.formData().catch(() => null)
      const email = typeof form?.get('email') === 'string' ? String(form.get('email')) : ''
      const nextPath = typeof form?.get('next') === 'string' ? String(form.get('next')) : null
      const url = new URL(request.url)
      const basePath = `/help/${params.workspaceSlug}`
      await requestPortalMagicLink({
        dbClients,
        env,
        workspaceId: context.workspace.id,
        portalId: context.portal?.id ?? null,
        email,
        originUrl: `${url.protocol}//${url.host}`,
        basePath,
        nextPath
      })
      return new Response(
        renderPortalLoginPage({
          title: context.portal?.name ?? `${context.workspace.name} Help Center`,
          homeHref: basePath,
          basePath,
          logoUrl: context.portal?.logoUrl ?? context.workspace.logoUrl,
          brandColor:
            context.portal?.brandColor ?? context.workspace.settingsJson?.brandColor ?? null,
          message:
            'If your email has access to this portal, we sent a one-time sign-in link. Check your inbox.'
        }),
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      )
    })
    .get('/help/:workspaceSlug/portal-auth/verify', async ({ params, request }) => {
      const context = await resolvePortalContext(dbClients, params.workspaceSlug, false)
      if (!context) return new Response('Portal not found', { status: 404 })
      const url = new URL(request.url)
      const token = url.searchParams.get('token') ?? ''
      const basePath = `/help/${params.workspaceSlug}`
      const consumed = await consumePortalMagicLink({
        dbClients,
        token,
        workspaceId: context.workspace.id,
        portalId: context.portal?.id ?? null,
        isSecure: url.protocol === 'https:',
        fallbackPath: basePath
      })
      if (!consumed.ok) {
        return new Response(
          renderPortalLoginPage({
            title: context.portal?.name ?? `${context.workspace.name} Help Center`,
            homeHref: basePath,
            basePath,
            error: consumed.error
          }),
          { status: 401, headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      }
      return new Response(null, {
        status: 302,
        headers: { Location: consumed.redirectTo, 'Set-Cookie': consumed.setCookie }
      })
    })
    .post('/help/:workspaceSlug/portal-auth/logout', async ({ params, request }) => {
      const clearCookie = await revokePortalSession({ dbClients, request })
      return new Response(null, {
        status: 303,
        headers: {
          Location: `/help/${params.workspaceSlug}`,
          'Set-Cookie': clearCookie
        }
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
