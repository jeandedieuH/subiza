import type { AppEnv } from '@subiza/env/server'
import { Elysia } from 'elysia'

const PLATFORM_ALLOWED_HEADERS = 'Content-Type, Authorization, x-workspace-id'
const WIDGET_ALLOWED_HEADERS = 'Content-Type, Authorization, Range'
const WIDGET_EXPOSED_HEADERS = 'Accept-Ranges, Content-Range, Content-Length'

interface CreateCorsPluginInput {
  env: Pick<AppEnv, 'APP_URL' | 'PLATFORM_URL' | 'ADMIN_URL'>
}

export function isPublicWidgetCorsPath(pathname: string) {
  return (
    pathname.startsWith('/api/v1/widget/') ||
    pathname.startsWith('/widget/') ||
    pathname.startsWith('/api/v1/public/help-center/') ||
    pathname === '/api/v1/csat'
  )
}

function preflightResponse() {
  return new Response(null, { status: 204 })
}

// The official cors plugin cannot express two different credentialed/public
// policies per path, and its preflight short-circuit prevented route-level
// widget overrides from running. Keep the policy in one onRequest hook so the
// headers are present even when validation or auth rejects the request later.
export function createCorsPlugin({ env }: CreateCorsPluginInput) {
  const allowedPlatformOrigins = new Set([env.APP_URL, env.PLATFORM_URL, env.ADMIN_URL])

  return new Elysia({ name: 'plugin:subiza-cors' }).onRequest(({ request, set }) => {
    const pathname = new URL(request.url).pathname
    const isOptions = request.method === 'OPTIONS'

    // Customer sites are unknown ahead of time and authenticate widget sessions
    // with bearer tokens, so these endpoints are publicly readable cross-origin.
    if (isPublicWidgetCorsPath(pathname)) {
      set.headers['access-control-allow-origin'] = '*'
      set.headers['access-control-allow-methods'] = 'GET, POST, OPTIONS'
      set.headers['access-control-allow-headers'] = WIDGET_ALLOWED_HEADERS
      set.headers['access-control-expose-headers'] = WIDGET_EXPOSED_HEADERS
      if (isOptions) return preflightResponse()
      return
    }

    const origin = request.headers.get('origin')
    if (!origin || !allowedPlatformOrigins.has(origin)) {
      if (isOptions) return preflightResponse()
      return
    }

    set.headers.vary = 'Origin'
    set.headers['access-control-allow-origin'] = origin
    set.headers['access-control-allow-credentials'] = 'true'
    set.headers['access-control-allow-headers'] = PLATFORM_ALLOWED_HEADERS

    if (!isOptions) return

    set.headers['access-control-allow-methods'] =
      request.headers.get('access-control-request-method') ??
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    set.headers['access-control-max-age'] = '5'
    return preflightResponse()
  })
}
