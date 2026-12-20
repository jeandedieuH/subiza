import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { decryptSecret, encryptSecret } from '@subiza/auth'
import * as dbModule from '@subiza/db'
import {
  createDbClients,
  type DbClients,
  eq,
  runMigrations,
  users,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import { type AppEnv, parseEnv } from '@subiza/env/server'
import * as sharedModule from '@subiza/shared'
import { generateUuidV7 } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import {
  flutterwavePaymentExactlyMatches,
  isNetworkAllowed,
  resolveMobileMoneyMarket,
  verifyFlutterwaveTransaction
} from '../../../../ee/src/billing/flutterwave'
import { verifyPolarWebhookSignature } from '../../../../ee/src/billing/polar'
import {
  canAddWorkspaceMember,
  releaseOverQuotaConversations,
  resolveWorkspaceEntitlement,
  userCanAccessWorkspaceOnCurrentPlan
} from '../libs/entitlements'
import { sendSystemEmail } from '../libs/system-email'
import { createAuthPlugin } from '../plugins/auth'

const env = {
  POLAR_API_BASE_URL: 'https://api.polar.example',
  POLAR_ACCESS_TOKEN: 'polar-token',
  FLUTTERWAVE_API_BASE_URL: 'https://api.flutterwave.example',
  FLUTTERWAVE_SECRET_KEY: 'flw-secret'
} as AppEnv

describe('Polar webhook signature verification', () => {
  function sign(payload: string, webhookId: string, timestamp: string, rawSecret = 'test-secret') {
    const secret = `whsec_${Buffer.from(rawSecret).toString('base64')}`
    const signature = createHmac('sha256', rawSecret)
      .update(`${webhookId}.${timestamp}.${payload}`)
      .digest('base64')
    return { secret, signature }
  }

  test('accepts a valid Standard Webhooks v1 signature over the exact raw body', () => {
    const payload = '{"type":"order.paid","data":{"id":"order_1"}}'
    const webhookId = 'msg_123'
    const timestamp = String(Math.floor(Date.now() / 1000))
    const { secret, signature } = sign(payload, webhookId, timestamp)

    expect(
      verifyPolarWebhookSignature({
        payload,
        webhookId,
        timestamp,
        signatureHeader: `v1,${signature}`,
        secret
      })
    ).toBe(true)
  })

  test('rejects altered bodies, wrong secrets, missing headers, and stale timestamps', () => {
    const payload = '{"type":"order.paid"}'
    const webhookId = 'msg_123'
    const timestamp = String(Math.floor(Date.now() / 1000))
    const { secret, signature } = sign(payload, webhookId, timestamp)

    const base = { payload, webhookId, timestamp, signatureHeader: `v1,${signature}`, secret }
    expect(verifyPolarWebhookSignature({ ...base, payload: `${payload} ` })).toBe(false)
    expect(
      verifyPolarWebhookSignature({
        ...base,
        secret: `whsec_${Buffer.from('wrong').toString('base64')}`
      })
    ).toBe(false)
    expect(verifyPolarWebhookSignature({ ...base, webhookId: null })).toBe(false)
    expect(verifyPolarWebhookSignature({ ...base, signatureHeader: null })).toBe(false)
    expect(
      verifyPolarWebhookSignature({
        ...base,
        timestamp: String(Math.floor(Date.now() / 1000) - 301)
      })
    ).toBe(false)
  })
})

describe('Flutterwave mobile-money verification hardening', () => {
  test('market and network validation are country-scoped and case-insensitive', () => {
    const markets = [
      {
        country: 'Kenya',
        countryCode: 'KE',
        currency: 'KES',
        chargeType: 'mpesa',
        networks: ['MPESA']
      },
      {
        country: 'Ghana',
        countryCode: 'GH',
        currency: 'GHS',
        chargeType: 'mobile_money_ghana',
        networks: ['MTN', 'VODAFONE', 'AIRTELTIGO']
      }
    ] as const

    const kenya = resolveMobileMoneyMarket(markets, 'ke')
    expect(kenya?.chargeType).toBe('mpesa')
    expect(kenya && isNetworkAllowed(kenya, 'mpesa')).toBe(true)
    expect(kenya && isNetworkAllowed(kenya, 'mtn')).toBe(false)
    expect(resolveMobileMoneyMarket(markets, 'ng')).toBeNull()
  })

  test('fulfillment exact-match rejects wrong reference, currency, amount, or charged amount', () => {
    const verification = {
      txRef: 'subiza_expected',
      amount: 450,
      chargedAmount: 450,
      currency: 'GHS'
    }

    expect(
      flutterwavePaymentExactlyMatches({
        verification,
        txRef: 'subiza_expected',
        amount: 450,
        currency: 'GHS'
      })
    ).toBe(true)
    expect(
      flutterwavePaymentExactlyMatches({
        verification,
        txRef: 'subiza_other',
        amount: 450,
        currency: 'GHS'
      })
    ).toBe(false)
    expect(
      flutterwavePaymentExactlyMatches({
        verification,
        txRef: 'subiza_expected',
        amount: 451,
        currency: 'GHS'
      })
    ).toBe(false)
    expect(
      flutterwavePaymentExactlyMatches({
        verification,
        txRef: 'subiza_expected',
        amount: 450,
        currency: 'KES'
      })
    ).toBe(false)
    expect(
      flutterwavePaymentExactlyMatches({
        verification: { ...verification, chargedAmount: 449 },
        txRef: 'subiza_expected',
        amount: 450,
        currency: 'GHS'
      })
    ).toBe(false)
  })

  test('provider verification classifies successful, failed, and pending statuses', async () => {
    const originalFetch = globalThis.fetch
    const statuses = ['successful', 'failed', 'pending'] as const
    const seen: string[] = []
    globalThis.fetch = (async (input: unknown) => {
      seen.push(String(input))
      const status = statuses[seen.length - 1] ?? 'pending'
      return new Response(
        JSON.stringify({
          status: 'success',
          data: {
            id: 12345,
            status,
            tx_ref: 'subiza_tx',
            amount: 100,
            charged_amount: 100,
            currency: 'kes'
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }) as typeof fetch

    try {
      const successful = await verifyFlutterwaveTransaction({ env, transactionId: '12345' })
      expect(successful.successful).toBe(true)
      expect(successful.failed).toBe(false)
      expect(successful.currency).toBe('KES')

      const failed = await verifyFlutterwaveTransaction({ env, transactionId: '12345' })
      expect(failed.failed).toBe(true)
      expect(failed.successful).toBe(false)

      const pending = await verifyFlutterwaveTransaction({ env, transactionId: '12345' })
      expect(pending.pending).toBe(true)
      expect(pending.successful).toBe(false)
      expect(pending.failed).toBe(false)
      expect(seen[0]).toContain('/v3/transactions/12345/verify')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

const appUrl = process.env.DATABASE_URL
const adminUrl = process.env.DATABASE_ADMIN_URL
const hasDbEnv = Boolean(appUrl && adminUrl)

describe.skipIf(!hasDbEnv)('platform-admin complimentary billing enforcement (PostgreSQL)', () => {
  let clients: DbClients
  let billingApp: { handle: (request: Request) => Promise<Response> }
  const workspaceId = generateUuidV7()
  const ownerId = generateUuidV7()
  const ownerEmail = `billing-admin-${ownerId.replaceAll('-', '')}@example.com`

  beforeAll(async () => {
    clients = createDbClients({ appUrl: appUrl as string, adminUrl: adminUrl as string })
    await runMigrations({ adminPool: clients.adminPool })
    await clients.adminDb.insert(users).values({
      id: ownerId,
      name: 'Billing platform admin',
      email: ownerEmail,
      emailVerified: true
    })
    await clients.adminDb.insert(workspaces).values({
      id: workspaceId,
      slug: `billing-exempt-${workspaceId.slice(0, 8)}`,
      name: 'Billing exemption test workspace',
      planTier: 'free',
      hmacSecretEncrypted: 'v1:test:test:test'
    })
    await clients.adminDb.insert(workspaceMembers).values({
      id: generateUuidV7(),
      workspaceId,
      userId: ownerId,
      role: 'owner'
    })

    const env = parseEnv({
      NODE_ENV: 'test',
      DATABASE_URL: appUrl as string,
      SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
      LOG_LEVEL: 'silent',
      SUBIZA_DEPLOYMENT_MODE: 'cloud',
      ADMIN_ALLOWLIST_EMAILS: ownerEmail,
      APP_URL: 'http://localhost:3001',
      PLATFORM_URL: 'http://localhost:3000'
    })
    const session = {
      user: { id: ownerId, email: ownerEmail, name: 'Billing platform admin', emailVerified: true },
      session: { id: 'billing-test-session' }
    }
    const auth = {
      api: {
        getSession: async () => session
      }
    } as never
    const authPlugin = createAuthPlugin({ auth, dbClients: clients, env })
    // Keep /ee out of the server tsconfig graph: it is runtime-loaded TypeScript and is
    // type-checked separately through tsconfig.ee-check.json.
    const billingModulePath = '../../../../ee/src/billing/index'
    const { createEnterpriseBillingModule } = (await import(billingModulePath)) as {
      createEnterpriseBillingModule: (input: unknown) => {
        handle: (request: Request) => Promise<Response>
      }
    }
    billingApp = createEnterpriseBillingModule({
      app: new Elysia(),
      dbClients: clients,
      auth,
      authPlugin,
      keyConfig: {
        currentKeyHex: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
      },
      env,
      logger: {
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
        debug: () => undefined
      } as never,
      deps: {
        Elysia,
        z,
        encryptSecret,
        decryptSecret,
        db: dbModule,
        shared: sharedModule,
        sendSystemEmail,
        resolveWorkspaceEntitlement,
        canAddWorkspaceMember,
        releaseOverQuotaConversations,
        userCanAccessWorkspaceOnCurrentPlan
      }
    })
  })

  afterAll(async () => {
    if (!clients) return
    await clients.adminDb.delete(workspaces).where(eq(workspaces.id, workspaceId))
    await clients.adminDb.delete(users).where(eq(users.id, ownerId))
    await clients.close()
  })

  test('billing status exposes the complimentary exemption and unlimited conversations', async () => {
    const response = await billingApp.handle(
      new Request(`http://localhost/api/v1/workspaces/${workspaceId}/ee/billing`)
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      subscription: { isPlatformAdminExempt: boolean }
      usage: { conversationLimit: number | null }
    }
    expect(body.subscription.isPlatformAdminExempt).toBe(true)
    expect(body.usage.conversationLimit).toBeNull()
  })

  test('checkout, top-up, and portal endpoints hard-reject complimentary workspaces', async () => {
    const base = `/api/v1/workspaces/${workspaceId}/ee/billing`
    const mobileMoney = {
      countryCode: 'GH',
      network: 'MTN',
      phoneNumber: '+233241234567'
    }
    const cases = [
      { path: '/checkout/polar', body: { planTier: 'growth', interval: 'monthly' } },
      { path: '/credits/topup/polar', body: { credits: 500 } },
      {
        path: '/checkout/mobile-money',
        body: { ...mobileMoney, planTier: 'growth', interval: 'monthly' }
      },
      { path: '/credits/topup/mobile-money', body: { ...mobileMoney, credits: 500 } }
    ] as const

    for (const item of cases) {
      const response = await billingApp.handle(
        new Request(`http://localhost${base}${item.path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(item.body)
        })
      )
      expect(response.status).toBe(403)
      const body = (await response.json()) as { error?: string }
      expect(body.error).toBe('This workspace is complimentary and does not use billing')
    }

    const portal = await billingApp.handle(
      new Request(`http://localhost${base}/portal`, { method: 'POST' })
    )
    expect(portal.status).toBe(403)

    const intents = await clients.adminDb
      .select()
      .from(dbModule.paymentIntents)
      .where(eq(dbModule.paymentIntents.workspaceId, workspaceId))
    expect(intents).toHaveLength(0)
  })
})
