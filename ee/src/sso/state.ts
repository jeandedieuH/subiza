import { createHmac, timingSafeEqual } from 'node:crypto'

export function signSsoState(payload: Record<string, unknown>, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySsoState<T extends Record<string, unknown>>(
  state: string,
  secret: string
): T | null {
  const dotIdx = state.indexOf('.')
  if (dotIdx <= 0) return null
  const encoded = state.slice(0, dotIdx)
  const sig = state.slice(dotIdx + 1)
  const expected = createHmac('sha256', secret).update(encoded).digest('base64url')
  const sigBuf = Buffer.from(sig, 'utf8')
  const expBuf = Buffer.from(expected, 'utf8')
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T
  } catch {
    return null
  }
}
