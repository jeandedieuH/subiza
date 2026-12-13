import { describe, expect, test } from 'bun:test'
import { createAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { createApp } from '../app'
import { createLogger } from '../libs/logger'
import { getLiveHealth } from '../modules/health/service'

function createTestEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent'
  })
}

describe('@subiza/server modules & services', () => {
  test('decoupled health service returns live payload', () => {
    const live = getLiveHealth()
    expect(live.status).toBe('ok')
    expect(live.service).toBe('subiza-server')
    expect(typeof live.timestamp).toBe('string')
  })

  test('serves /health/live, protects /api/v1/workspaces, and validates setup input', async () => {
    const env = createTestEnv()
    const fakeDb = {
      execute: async () => ({ rows: [{ initialized: true }] })
    } as unknown as DbClients['appDb']
    const fakeClients = {
      appDb: fakeDb,
      adminDb: fakeDb
    } as DbClients

    const auth = createAuth({
      db: fakeDb,
      env,
      signupPolicy: () => ({ allowed: true })
    })
    const app = await createApp({
      env,
      dbClients: fakeClients,
      auth,
      logger: createLogger('silent')
    })
    // Async plugins (notably static assets) register routes only after modules settle;
    // waiting here exercises the same route table that `.listen()` serves.
    await app.modules

    // Widget sessions are embedded from arbitrary customer domains, so their CORS
    // contract intentionally differs from the cookie-based platform/admin API.
    const widgetPreflightRes = await app.handle(
      new Request('http://localhost/api/v1/widget/init', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://customer.example',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      })
    )
    expect(widgetPreflightRes.status).toBe(204)
    expect(widgetPreflightRes.headers.get('access-control-allow-origin')).toBe('*')
    expect(widgetPreflightRes.headers.get('access-control-allow-credentials')).toBeNull()
    expect(widgetPreflightRes.headers.get('access-control-allow-methods')).toBe(
      'GET, POST, OPTIONS'
    )
    expect(widgetPreflightRes.headers.get('access-control-allow-headers')).toBe(
      'Content-Type, Authorization, Range'
    )

    // Error responses need the same public widget CORS headers: browsers block the
    // response before application code can handle validation or authentication failures.
    const widgetErrorCorsRes = await app.handle(
      new Request('http://localhost/api/v1/widget/init', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://customer.example'
        },
        body: JSON.stringify({})
      })
    )
    expect(widgetErrorCorsRes.status).toBe(422)
    expect(widgetErrorCorsRes.headers.get('access-control-allow-origin')).toBe('*')
    expect(widgetErrorCorsRes.headers.get('access-control-allow-credentials')).toBeNull()

    // The public launcher configuration endpoint shares the same embeddable CORS
    // contract: any customer origin may read it, without credentials.
    const widgetConfigPreflightRes = await app.handle(
      new Request('http://localhost/api/v1/widget/config?workspaceId=ws_1', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://customer.example',
          'Access-Control-Request-Method': 'GET'
        }
      })
    )
    expect(widgetConfigPreflightRes.status).toBe(204)
    expect(widgetConfigPreflightRes.headers.get('access-control-allow-origin')).toBe('*')
    expect(widgetConfigPreflightRes.headers.get('access-control-allow-credentials')).toBeNull()

    const widgetConfigErrorCorsRes = await app.handle(
      new Request('http://localhost/api/v1/widget/config', {
        headers: { Origin: 'https://customer.example' }
      })
    )
    expect(widgetConfigErrorCorsRes.status).toBe(422)
    expect(widgetConfigErrorCorsRes.headers.get('access-control-allow-origin')).toBe('*')

    // The cookie-based product API remains restricted to the configured product origins.
    const platformPreflightRes = await app.handle(
      new Request('http://localhost/api/v1/workspaces', {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:3000',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      })
    )
    expect(platformPreflightRes.status).toBe(204)
    expect(platformPreflightRes.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:3000'
    )
    expect(platformPreflightRes.headers.get('access-control-allow-credentials')).toBe('true')

    const disallowedPreflightRes = await app.handle(
      new Request('http://localhost/api/v1/workspaces', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://attacker.example',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      })
    )
    expect(disallowedPreflightRes.status).toBe(204)
    expect(disallowedPreflightRes.headers.get('access-control-allow-origin')).toBeNull()

    const liveRes = await app.handle(new Request('http://localhost/health/live'))
    expect(liveRes.status).toBe(200)
    const liveJson = (await liveRes.json()) as { status: string; service: string }
    expect(liveJson.status).toBe('ok')
    expect(liveJson.service).toBe('subiza-server')

    const instanceRes = await app.handle(new Request('http://localhost/api/v1/instance'))
    expect(instanceRes.status).toBe(200)
    const instanceJson = (await instanceRes.json()) as {
      mode: string
      signupEnabled: boolean
      emailVerificationRequired: boolean
      socialProviders: string[]
    }
    expect(instanceJson.mode).toBe('self-hosted')
    expect(instanceJson.signupEnabled).toBe(false)
    expect(instanceJson.emailVerificationRequired).toBe(false)
    expect(instanceJson.socialProviders).toEqual([])

    const unauthRes = await app.handle(new Request('http://localhost/api/v1/workspaces'))
    expect(unauthRes.status).toBe(401)

    const createWsUnauthRes = await app.handle(
      new Request('http://localhost/api/v1/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Acme', slug: 'acme' })
      })
    )
    expect(createWsUnauthRes.status).toBe(401)

    const badSetupRes = await app.handle(
      new Request('http://localhost/api/v1/setup/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerEmail: 'not-an-email' })
      })
    )
    expect(badSetupRes.status).toBe(422)

    // OpenAPI generation is part of the public API contract: expanded API-key routers must
    // appear in the machine-readable document served alongside the Scalar UI.
    const docsRes = await app.handle(new Request('http://localhost/docs/json'))
    expect(docsRes.status).toBe(200)
    const docsJson = (await docsRes.json()) as { paths?: Record<string, unknown> }
    const paths = Object.keys(docsJson.paths ?? {})
    for (const requiredPath of [
      '/api/v1/public/workspaces/{workspaceId}/teams',
      '/api/v1/public/workspaces/{workspaceId}/knowledge/articles',
      '/api/v1/public/workspaces/{workspaceId}/analytics/dashboard',
      '/api/v1/public/workspaces/{workspaceId}/webhooks',
      '/api/v1/public/workspaces/{workspaceId}/workflows',
      '/api/v1/public/workspaces/{workspaceId}/channels',
      '/api/v1/public/workspaces/{workspaceId}/integrations',
      '/api/v1/public/workspaces/{workspaceId}/gdpr/requests',
      '/api/v1/workspaces/{workspaceId}/kb/portals',
      '/api/v1/public/help-center/articles',
      '/api/v1/public/help-center/search'
    ]) {
      expect(paths).toContain(requiredPath)
    }

    // Verify Better Auth is mounted at root /api/auth/* (not prefixed under /api/v1/workspaces)
    const authOkRes = await app.handle(new Request('http://localhost/api/auth/ok'))
    expect(authOkRes.status).toBe(200)
    const sessionRes = await app.handle(new Request('http://localhost/api/auth/get-session'))
    expect(sessionRes.status).toBe(200)

    // Regression: auth POST bodies must reach Better Auth untouched. Elysia decides per-route
    // whether to parse the body via static hook analysis — global hooks it cannot prove
    // body-free (notably typed `onError(Class, …)` wrappers) make it pre-consume the stream,
    // and Better Auth then fails every sign-in/sign-up with ERR_BODY_ALREADY_USED. A 400
    // INVALID_EMAIL proves Better Auth itself read and validated the JSON payload.
    const signInRes = await app.handle(
      new Request('http://localhost/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: 'password123' })
      })
    )
    expect(signInRes.status).toBe(400)
    const signInJson = (await signInRes.json()) as { code?: string }
    expect(signInJson.code).toBe('INVALID_EMAIL')

    // Verify SPA root responds cleanly when built assets exist
    const rootRes = await app.handle(new Request('http://localhost/'))
    expect([200, 404]).toContain(rootRes.status)

    // M1 guards: unauthenticated inbox conversations & widget message sends reject cleanly
    const convUnauthRes = await app.handle(
      new Request(
        'http://localhost/api/v1/workspaces/00000000-0000-7000-8000-000000000001/conversations'
      )
    )
    expect(convUnauthRes.status).toBe(401)

    const widgetBadInitRes = await app.handle(
      new Request('http://localhost/api/v1/widget/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
    )
    expect(widgetBadInitRes.status).toBe(422)

    const widgetUnauthMsgRes = await app.handle(
      new Request('http://localhost/api/v1/widget/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bodyMarkdown: 'Hello' })
      })
    )
    expect(widgetUnauthMsgRes.status).toBe(401)

    // Workspace management endpoints require authentication
    const wsId = '00000000-0000-7000-8000-000000000001'
    const teamId = '00000000-0000-7000-8000-000000000002'
    const userId = '00000000-0000-7000-8000-000000000003'
    const protectedRequests = [
      new Request(`http://localhost/api/v1/workspaces/${wsId}`, { method: 'DELETE' }),
      new Request(`http://localhost/api/v1/workspaces/${wsId}/hmac-secret`),
      new Request(`http://localhost/api/v1/workspaces/${wsId}/kb/portals`),
      new Request(`http://localhost/api/v1/workspaces/${wsId}/audit-logs`),
      new Request(`http://localhost/api/v1/workspaces/${wsId}/teams/${teamId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Support' })
      }),
      new Request(`http://localhost/api/v1/workspaces/${wsId}/members/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'admin' })
      })
    ]
    for (const req of protectedRequests) {
      const res = await app.handle(req)
      expect(res.status).toBe(401)
    }

    await app.stop()
  })
})
