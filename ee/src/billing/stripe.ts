import { createHmac, timingSafeEqual } from 'node:crypto'
import type { BillingPlanTier } from '@subiza/shared'

export interface BillingPlanSpec {
  tier: BillingPlanTier
  name: string
  monthlyUsdPerSeat: number
  seatLimit: number
  monthlyAiCredits: number
}

export const BILLING_PLAN_CATALOG: Record<BillingPlanTier, BillingPlanSpec> = {
  free: {
    tier: 'free',
    name: 'Free',
    monthlyUsdPerSeat: 0,
    seatLimit: 5,
    monthlyAiCredits: 250
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    monthlyUsdPerSeat: 19,
    seatLimit: 15,
    monthlyAiCredits: 2000
  },
  pro: {
    tier: 'pro',
    name: 'Pro',
    monthlyUsdPerSeat: 49,
    seatLimit: 50,
    monthlyAiCredits: 10_000
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise',
    monthlyUsdPerSeat: 99,
    seatLimit: 250,
    monthlyAiCredits: 50_000
  }
}

export const AI_CREDIT_TOPUP_PACK_CREDITS = 1000
export const AI_CREDIT_TOPUP_PACK_USD = 20

/**
 * Verifies Stripe's `Stripe-Signature: t=<ts>,v1=<hmac>` header using HMAC-SHA256
 * and rejects signatures older than 5 minutes.
 */
export function verifyStripeWebhookSignature({
  payload,
  signatureHeader,
  webhookSecret,
  nowSec = Math.floor(Date.now() / 1000)
}: {
  payload: string
  signatureHeader: string | null
  webhookSecret: string
  nowSec?: number
}): boolean {
  if (!signatureHeader || !webhookSecret) return false
  let timestamp: number | null = null
  const signatures: string[] = []
  for (const part of signatureHeader.split(',')) {
    const [rawKey, rawVal] = part.split('=', 2)
    if (!rawKey || !rawVal) continue
    const key = rawKey.trim()
    const val = rawVal.trim()
    if (key === 't') {
      const parsed = Number(val)
      if (Number.isFinite(parsed)) timestamp = parsed
    } else if (key === 'v1') {
      signatures.push(val)
    }
  }
  if (timestamp === null || signatures.length === 0) return false
  if (Math.abs(nowSec - timestamp) > 300) return false

  const expected = createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest('hex')
  const expectedBuf = Buffer.from(expected, 'utf8')

  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'utf8')
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)
  })
}

export async function createStripeCheckoutSession({
  secretKey,
  priceId,
  quantity,
  mode,
  successUrl,
  cancelUrl,
  customerId,
  metadata
}: {
  secretKey: string
  priceId: string
  quantity: number
  mode: 'subscription' | 'payment'
  successUrl: string
  cancelUrl: string
  customerId?: string | null
  metadata: Record<string, string>
}): Promise<{ id: string; url: string }> {
  const params = new URLSearchParams({
    mode,
    success_url: successUrl,
    cancel_url: cancelUrl,
    'line_items[0][price]': priceId,
    'line_items[0][quantity]': String(quantity)
  })
  if (customerId) params.set('customer', customerId)
  for (const [k, v] of Object.entries(metadata)) {
    params.set(`metadata[${k}]`, v)
  }

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`Stripe checkout error (${res.status}): ${errText}`)
  }
  const data = (await res.json()) as { id: string; url: string }
  return { id: data.id, url: data.url }
}

export async function createStripePortalSession({
  secretKey,
  customerId,
  returnUrl
}: {
  secretKey: string
  customerId: string
  returnUrl: string
}): Promise<{ url: string }> {
  const params = new URLSearchParams({
    customer: customerId,
    return_url: returnUrl
  })
  const res = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`Stripe portal error (${res.status}): ${errText}`)
  }
  const data = (await res.json()) as { url: string }
  return { url: data.url }
}
