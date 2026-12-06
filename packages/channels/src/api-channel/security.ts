import { createHmac, timingSafeEqual } from 'node:crypto'

export function signApiChannelPayload({
  secret,
  timestamp,
  rawBody
}: {
  secret: string
  timestamp: number
  rawBody: string
}): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
}

/** Verifies signed API-channel callbacks with a five-minute replay window. */
export function verifyApiChannelSignature({
  secret,
  timestamp,
  signature,
  rawBody,
  now = Date.now(),
  toleranceMs = 300_000
}: {
  secret: string
  timestamp: number
  signature: string | null
  rawBody: string
  now?: number
  toleranceMs?: number
}): boolean {
  if (!secret || !signature || !Number.isFinite(timestamp)) return false
  if (Math.abs(now - timestamp) > toleranceMs) return false
  const expected = signApiChannelPayload({ secret, timestamp, rawBody })
  const a = Buffer.from(expected)
  const b = Buffer.from(signature)
  return a.length === b.length && timingSafeEqual(a, b)
}
