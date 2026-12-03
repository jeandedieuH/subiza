import { describe, expect, test } from 'bun:test'
import type { DbClients } from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { isReservedWorkspaceSlug, workspaceSlugSchema } from '@subiza/shared'
import { runWithTrustedSignup } from '../libs/signup-context'
import { createServerSignupPolicy } from '../libs/signup-policy'
import { resolveWorkspaceCreationEligibility } from '../modules/workspaces/provisioning'

function createFakeDbClients(hasPendingInvite = false): DbClients {
  const fakeDb = {
    execute: async () => ({ rows: [{ has_invite: hasPendingInvite }] })
  } as unknown as DbClients['appDb']
  return { appDb: fakeDb, adminDb: fakeDb } as DbClients
}

function createEnv(overrides: Record<string, string> = {}) {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent',
    ...overrides
  })
}

describe('sign-up policy & workspace onboarding rules', () => {
  test('createServerSignupPolicy denies public sign-up on self-hosted', async () => {
    const policy = createServerSignupPolicy({
      dbClients: createFakeDbClients(false),
      env: createEnv({ SUBIZA_DEPLOYMENT_MODE: 'self-hosted' })
    })

    const decision = await policy({ email: 'stranger@example.com', emailVerified: false })
    expect(decision.allowed).toBe(false)
  })

  test('createServerSignupPolicy allows trusted setup and matching invitation context', async () => {
    const policy = createServerSignupPolicy({
      dbClients: createFakeDbClients(false),
      env: createEnv({ SUBIZA_DEPLOYMENT_MODE: 'self-hosted' })
    })

    const setupAllowed = await runWithTrustedSignup(
      { reason: 'setup', email: 'owner@acme.dev' },
      async () => await policy({ email: 'OWNER@acme.dev', emailVerified: false })
    )
    expect(setupAllowed).toEqual({ allowed: true })

    const mismatchDenied = await runWithTrustedSignup(
      { reason: 'setup', email: 'owner@acme.dev' },
      async () => await policy({ email: 'other@acme.dev', emailVerified: false })
    )
    expect(mismatchDenied.allowed).toBe(false)
  })

  test('createServerSignupPolicy allows cloud mode and verified invitees on self-hosted', async () => {
    const cloudPolicy = createServerSignupPolicy({
      dbClients: createFakeDbClients(false),
      env: createEnv({ SUBIZA_DEPLOYMENT_MODE: 'cloud' })
    })
    expect(await cloudPolicy({ email: 'anyone@example.com', emailVerified: false })).toEqual({
      allowed: true
    })

    const invitedPolicy = createServerSignupPolicy({
      dbClients: createFakeDbClients(true),
      env: createEnv({ SUBIZA_DEPLOYMENT_MODE: 'self-hosted' })
    })
    expect(await invitedPolicy({ email: 'invitee@acme.dev', emailVerified: true })).toEqual({
      allowed: true
    })
    expect((await invitedPolicy({ email: 'invitee@acme.dev', emailVerified: false })).allowed).toBe(
      false
    )
  })

  test('resolveWorkspaceCreationEligibility enforces cloud limits and self-hosted owner rule', () => {
    const cloudEnv = createEnv({ SUBIZA_DEPLOYMENT_MODE: 'cloud', MAX_OWNED_WORKSPACES: '3' })
    expect(
      resolveWorkspaceCreationEligibility({ env: cloudEnv, ownedCount: 0, emailVerified: false })
        .canCreate
    ).toBe(false)
    expect(
      resolveWorkspaceCreationEligibility({ env: cloudEnv, ownedCount: 0, emailVerified: true })
        .canCreate
    ).toBe(true)
    expect(
      resolveWorkspaceCreationEligibility({ env: cloudEnv, ownedCount: 3, emailVerified: true })
        .canCreate
    ).toBe(false)

    const selfHostedEnv = createEnv({ SUBIZA_DEPLOYMENT_MODE: 'self-hosted' })
    expect(
      resolveWorkspaceCreationEligibility({
        env: selfHostedEnv,
        ownedCount: 0,
        emailVerified: true
      }).canCreate
    ).toBe(false)
    expect(
      resolveWorkspaceCreationEligibility({
        env: selfHostedEnv,
        ownedCount: 1,
        emailVerified: false
      }).canCreate
    ).toBe(true)
  })

  test('workspaceSlugSchema rejects reserved slugs and invalid formats', () => {
    expect(isReservedWorkspaceSlug('api')).toBe(true)
    expect(isReservedWorkspaceSlug('signup')).toBe(true)
    expect(workspaceSlugSchema.safeParse('api').success).toBe(false)
    expect(workspaceSlugSchema.safeParse('admin').success).toBe(false)
    expect(workspaceSlugSchema.safeParse('-bad').success).toBe(false)
    expect(workspaceSlugSchema.safeParse('acme-support').success).toBe(true)
  })
})
