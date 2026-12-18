import { createHmac, timingSafeEqual } from 'node:crypto'
import type { AppEnv } from '@subiza/env/server'
import type { BillingInterval, PaidSelfServeTier } from '@subiza/shared'

export interface PolarCheckoutResult {
  id: string
  url: string
}

function polarBaseUrl(env: AppEnv): string {
  return env.POLAR_API_BASE_URL.replace(/\/$/, '')
}

async function polarRequest<T>({
  env,
  method,
  path,
  body
}: {
  env: AppEnv
  method: 'GET' | 'POST' | 'PATCH'
  path: string
  body?: Record<string, unknown>
}): Promise<T> {
  if (!env.POLAR_ACCESS_TOKEN) throw new Error('POLAR_ACCESS_TOKEN is not configured')
  const response = await fetch(`${polarBaseUrl(env)}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.POLAR_ACCESS_TOKEN}`,
      'content-type': 'application/json',
      'polar-version': '2026-10'
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`Polar API ${response.status}: ${text.slice(0, 500)}`)
  }
  return (text ? JSON.parse(text) : {}) as T
}

export function resolvePolarPlanProductId({
  env,
  tier,
  interval
}: {
  env: AppEnv
  tier: PaidSelfServeTier
  interval: BillingInterval
}): string | undefined {
  if (tier === 'starter') {
    return interval === 'annual'
      ? env.POLAR_PRODUCT_STARTER_ANNUAL
      : env.POLAR_PRODUCT_STARTER_MONTHLY
  }
  if (tier === 'growth') {
    return interval === 'annual'
      ? env.POLAR_PRODUCT_GROWTH_ANNUAL
      : env.POLAR_PRODUCT_GROWTH_MONTHLY
  }
  return interval === 'annual' ? env.POLAR_PRODUCT_SCALE_ANNUAL : env.POLAR_PRODUCT_SCALE_MONTHLY
}

export function resolvePolarCreditProductId({
  env,
  credits
}: {
  env: AppEnv
  credits: 500 | 1000 | 2500
}): string | undefined {
  if (credits === 500) return env.POLAR_PRODUCT_CREDITS_500
  if (credits === 1000) return env.POLAR_PRODUCT_CREDITS_1000
  return env.POLAR_PRODUCT_CREDITS_2500
}

export function describePolarProduct({
  env,
  productId
}: {
  env: AppEnv
  productId: string | null | undefined
}):
  | { kind: 'plan'; planTier: PaidSelfServeTier; interval: BillingInterval }
  | { kind: 'topup'; credits: 500 | 1000 | 2500 }
  | null {
  if (!productId) return null
  for (const tier of ['starter', 'growth', 'scale'] as const) {
    for (const interval of ['monthly', 'annual'] as const) {
      if (resolvePolarPlanProductId({ env, tier, interval }) === productId) {
        return { kind: 'plan', planTier: tier, interval }
      }
    }
  }
  for (const credits of [500, 1000, 2500] as const) {
    if (resolvePolarCreditProductId({ env, credits }) === productId)
      return { kind: 'topup', credits }
  }
  return null
}

export async function createPolarCheckout({
  env,
  workspaceId,
  productId,
  successUrl,
  metadata
}: {
  env: AppEnv
  workspaceId: string
  productId: string
  successUrl: string
  metadata: Record<string, string>
}): Promise<PolarCheckoutResult> {
  return polarRequest<PolarCheckoutResult>({
    env,
    method: 'POST',
    path: '/v1/checkouts/',
    body: {
      products: [productId],
      external_customer_id: workspaceId,
      success_url: successUrl,
      metadata
    }
  })
}

export async function createPolarCustomerSession({
  env,
  workspaceId
}: {
  env: AppEnv
  workspaceId: string
}): Promise<{ customerPortalUrl: string }> {
  const result = await polarRequest<{ customer_portal_url?: string; customerPortalUrl?: string }>({
    env,
    method: 'POST',
    path: '/v1/customer-sessions/',
    body: { external_customer_id: workspaceId }
  })
  return { customerPortalUrl: result.customer_portal_url ?? result.customerPortalUrl ?? '' }
}

export async function updatePolarSubscription({
  env,
  subscriptionId,
  productId,
  prorationBehavior
}: {
  env: AppEnv
  subscriptionId: string
  productId: string
  prorationBehavior: 'invoice' | 'next_period'
}) {
  return polarRequest<Record<string, unknown>>({
    env,
    method: 'PATCH',
    path: `/v1/subscriptions/${subscriptionId}`,
    body: { product_id: productId, proration_behavior: prorationBehavior }
  })
}

function decodeWebhookSecret(secret: string): Buffer {
  const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret
  return Buffer.from(raw, 'base64')
}

/**
 * Verifies Polar's Standard Webhooks signature over `${id}.${timestamp}.${rawBody}`.
 * The raw body is mandatory; verifying a re-serialized JSON object would be unsafe.
 */
export function verifyPolarWebhookSignature({
  payload,
  webhookId,
  timestamp,
  signatureHeader,
  secret,
  toleranceSeconds = 300
}: {
  payload: string
  webhookId: string | null
  timestamp: string | null
  signatureHeader: string | null
  secret: string
  toleranceSeconds?: number
}): boolean {
  if (!webhookId || !timestamp || !signatureHeader) return false
  const timestampSeconds = Number(timestamp)
  if (!Number.isFinite(timestampSeconds)) return false
  const age = Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds)
  if (age > toleranceSeconds) return false

  const signedPayload = `${webhookId}.${timestamp}.${payload}`
  const expected = createHmac('sha256', decodeWebhookSecret(secret)).update(signedPayload).digest()
  for (const part of signatureHeader.split(' ')) {
    const [version, signature] = part.split(',', 2)
    if (version !== 'v1' || !signature) continue
    const candidate = Buffer.from(signature, 'base64')
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) return true
  }
  return false
}
