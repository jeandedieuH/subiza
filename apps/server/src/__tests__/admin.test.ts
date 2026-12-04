import { describe, expect, test } from 'bun:test'
import { createAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { createApp } from '../app'
import { createLogger } from '../libs/logger'
import {
  invalidatePlatformAiCache,
  resolveEffectiveWorkspaceAi
} from '../modules/ai/managed-runtime'
import { resolvePlatformAccess } from '../plugins/auth'

function createTestEnv(overrides: Record<string, string> = {}) {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent',
    ...overrides
  })
}

describe('Platform Admin & Managed Cloud AI', () => {
  test('protects /api/v1/admin/* endpoints for unauthenticated callers', async () => {
    const env = createTestEnv({ SUBIZA_DEPLOYMENT_MODE: 'cloud' })
    const fakeDb = {
      execute: async () => ({ rows: [{ initialized: true }] })
    } as unknown as DbClients['appDb']
    const fakeClients = { appDb: fakeDb, adminDb: fakeDb } as DbClients
    const auth = createAuth({ db: fakeDb, env, signupPolicy: () => ({ allowed: true }) })
    const app = await createApp({
      env,
      dbClients: fakeClients,
      auth,
      logger: createLogger('silent')
    })
    await app.modules

    const res = await app.handle(new Request('http://localhost/api/v1/admin/overview'))
    expect(res.status).toBe(401)
  })

  test('elevates allowlisted email to super_admin in resolvePlatformAccess', async () => {
    const env = createTestEnv({
      ADMIN_ALLOWLIST_EMAILS: 'founder@subiza.dev, ops@subiza.dev'
    })
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ platformRole: 'user', twoFactorEnabled: true }]
          })
        })
      })
    } as unknown as DbClients['adminDb']

    const founder = await resolvePlatformAccess({
      dbClients: { appDb: fakeDb, adminDb: fakeDb } as DbClients,
      env,
      userId: '01950000-0000-7000-8000-000000000099',
      email: 'Founder@subiza.dev'
    })
    expect(founder.role).toBe('super_admin')

    const regular = await resolvePlatformAccess({
      dbClients: { appDb: fakeDb, adminDb: fakeDb } as DbClients,
      env,
      userId: '01950000-0000-7000-8000-000000000100',
      email: 'customer@example.com'
    })
    expect(regular.role).toBe('user')
  })

  test('resolves managed Gateway AI in cloud mode vs BYOK in self-hosted mode', async () => {
    invalidatePlatformAiCache()
    const keyConfig = {
      currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    }
    const fakeDb = {} as unknown as DbClients['adminDb']
    const fakeClients = { appDb: fakeDb, adminDb: fakeDb } as DbClients

    const selfHosted = await resolveEffectiveWorkspaceAi({
      dbClients: fakeClients,
      keyConfig,
      env: createTestEnv({ SUBIZA_DEPLOYMENT_MODE: 'self-hosted' }),
      workspaceId: '01950000-0000-7000-8000-000000000010',
      configuredAutonomyMode: 'autonomous',
      configuredModels: {
        routerModel: 'openai:gpt-4o-mini',
        agentModel: 'openai:gpt-4o-mini',
        copilotModel: 'openai:gpt-4o'
      }
    })
    expect(selfHosted.managed.enabled).toBe(false)
    expect(selfHosted.billingSource).toBe('byok')
    expect(selfHosted.managed.effectiveModels.router).toBe('openai:gpt-4o-mini')

    invalidatePlatformAiCache()
    const cloud = await resolveEffectiveWorkspaceAi({
      dbClients: fakeClients,
      keyConfig,
      env: createTestEnv({
        SUBIZA_DEPLOYMENT_MODE: 'cloud',
        AI_GATEWAY_API_KEY: 'vck_test_key'
      }),
      workspaceId: '01950000-0000-7000-8000-000000000010',
      configuredAutonomyMode: 'autonomous',
      configuredModels: {
        routerModel: 'openai:gpt-4o-mini',
        agentModel: 'openai:gpt-4o-mini',
        copilotModel: 'openai:gpt-4o'
      }
    })
    expect(cloud.managed.enabled).toBe(true)
    expect(cloud.billingSource).toBe('managed')
    expect(cloud.workspaceAiConfig.providers.gateway?.apiKey).toBe('vck_test_key')
    expect(cloud.managed.effectiveModels.router.startsWith('gateway:')).toBe(true)
  })
})
