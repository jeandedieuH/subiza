import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import type { AppEnv } from '@subiza/env/server'
import {
  flutterwavePaymentExactlyMatches,
  isNetworkAllowed,
  resolveMobileMoneyMarket,
  verifyFlutterwaveTransaction
} from '../../../../ee/src/billing/flutterwave'
import { verifyPolarWebhookSignature } from '../../../../ee/src/billing/polar'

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
