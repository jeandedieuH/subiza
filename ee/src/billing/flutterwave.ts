import type { AppEnv } from '@subiza/env/server'

export interface MobileMoneyMarket {
  country: string
  countryCode: string
  currency: string
  chargeType: string
  networks: readonly string[]
}

export interface FlutterwaveChargeResult {
  transactionId: string | null
  status: string
  authorization: Record<string, unknown>
  raw: Record<string, unknown>
}

export interface FlutterwaveVerification {
  successful: boolean
  failed: boolean
  pending: boolean
  transactionId: string
  txRef: string
  amount: number
  chargedAmount: number
  currency: string
  raw: Record<string, unknown>
}

function baseUrl(env: AppEnv): string {
  return env.FLUTTERWAVE_API_BASE_URL.replace(/\/$/, '')
}

async function flwRequest<T>({
  env,
  method,
  path,
  body
}: {
  env: AppEnv
  method: 'GET' | 'POST'
  path: string
  body?: Record<string, unknown>
}): Promise<T> {
  if (!env.FLUTTERWAVE_SECRET_KEY) throw new Error('FLUTTERWAVE_SECRET_KEY is not configured')
  const response = await fetch(`${baseUrl(env)}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.FLUTTERWAVE_SECRET_KEY}`,
      'content-type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const message = typeof json.message === 'string' ? json.message : `HTTP ${response.status}`
    throw new Error(`Flutterwave API error: ${message}`)
  }
  return json as T
}

export function resolveMobileMoneyMarket(
  markets: readonly MobileMoneyMarket[],
  countryCode: string
): MobileMoneyMarket | null {
  return markets.find((market) => market.countryCode === countryCode.toUpperCase()) ?? null
}

export function isNetworkAllowed(market: MobileMoneyMarket, network: string): boolean {
  const normalized = network.trim().toUpperCase()
  return market.networks.some((candidate) => candidate.toUpperCase() === normalized)
}

export async function initiateMobileMoneyCharge({
  env,
  market,
  amount,
  txRef,
  phoneNumber,
  network,
  email,
  fullName,
  redirectUrl
}: {
  env: AppEnv
  market: MobileMoneyMarket
  amount: number
  txRef: string
  phoneNumber: string
  network: string
  email: string
  fullName: string
  redirectUrl: string
}): Promise<FlutterwaveChargeResult> {
  const payload: Record<string, unknown> = {
    tx_ref: txRef,
    amount,
    currency: market.currency,
    email,
    phone_number: phoneNumber,
    fullname: fullName,
    redirect_url: redirectUrl
  }
  if (market.chargeType !== 'mpesa') payload.network = network.toUpperCase()
  if (market.chargeType === 'mobile_money_franco') payload.country = market.countryCode

  const result = await flwRequest<Record<string, unknown>>({
    env,
    method: 'POST',
    path: `/v3/charges?type=${encodeURIComponent(market.chargeType)}`,
    body: payload
  })
  const data = (result.data ?? {}) as Record<string, unknown>
  const meta = (data.meta ?? {}) as Record<string, unknown>
  const authorization = (meta.authorization ?? data.authorization ?? {}) as Record<string, unknown>
  return {
    transactionId: data.id == null ? null : String(data.id),
    status: String(data.status ?? result.status ?? 'pending'),
    authorization,
    raw: data
  }
}

/** Server-side verification is the only trusted source of Flutterwave payment truth. */
export async function verifyFlutterwaveTransaction({
  env,
  transactionId
}: {
  env: AppEnv
  transactionId: string
}): Promise<FlutterwaveVerification> {
  const result = await flwRequest<Record<string, unknown>>({
    env,
    method: 'GET',
    path: `/v3/transactions/${encodeURIComponent(transactionId)}/verify`
  })
  const data = (result.data ?? {}) as Record<string, unknown>
  const status = String(data.status ?? '').toLowerCase()
  return {
    successful: status === 'successful',
    failed: status === 'failed' || status === 'cancelled' || status === 'expired',
    pending: !['successful', 'failed', 'cancelled', 'expired'].includes(status),
    transactionId: String(data.id ?? transactionId),
    txRef: String(data.tx_ref ?? ''),
    amount: Number(data.amount ?? 0),
    chargedAmount: Number(data.charged_amount ?? data.amount ?? 0),
    currency: String(data.currency ?? '').toUpperCase(),
    raw: data
  }
}

/** Exact-match rule used before any mobile-money fulfillment. No client redirect or partial amount is trusted. */
export function flutterwavePaymentExactlyMatches({
  verification,
  txRef,
  amount,
  currency
}: {
  verification: Pick<FlutterwaveVerification, 'txRef' | 'amount' | 'chargedAmount' | 'currency'>
  txRef: string
  amount: number
  currency: string
}): boolean {
  return (
    verification.txRef === txRef &&
    verification.currency === currency &&
    verification.amount === amount &&
    verification.chargedAmount === amount
  )
}
