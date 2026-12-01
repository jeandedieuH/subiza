import { createHmac, timingSafeEqual } from 'node:crypto'

const DEFAULT_WIDGET_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60

export interface WidgetUserHashInput {
  hmacSecret: string
  externalUserId: string
}

export interface VerifyWidgetUserHashInput extends WidgetUserHashInput {
  userHash: string
}

export interface WidgetTokenPayload {
  workspaceId: string
  contactId: string
  anonymousToken?: string | undefined
  exp: number
}

export interface SignWidgetTokenInput {
  secret: string
  payload: {
    workspaceId: string
    contactId: string
    anonymousToken?: string | undefined
    ttlSeconds?: number | undefined
  }
}

export interface VerifyWidgetTokenInput {
  secret: string
  token: string
}

/**
 * Computes the canonical HMAC-SHA256 hex digest expected from host apps when
 * authenticating logged-in customers inside the embeddable widget.
 */
export function computeWidgetUserHash({ hmacSecret, externalUserId }: WidgetUserHashInput): string {
  return createHmac('sha256', hmacSecret).update(externalUserId, 'utf8').digest('hex')
}

export function verifyWidgetUserHash({
  hmacSecret,
  externalUserId,
  userHash
}: VerifyWidgetUserHashInput): boolean {
  if (!hmacSecret || !externalUserId || !/^[0-9a-fA-F]{64}$/.test(userHash)) {
    return false
  }

  const expected = Buffer.from(computeWidgetUserHash({ hmacSecret, externalUserId }), 'hex')
  const provided = Buffer.from(userHash.toLowerCase(), 'hex')
  if (expected.length !== provided.length) return false

  return timingSafeEqual(expected, provided)
}

function signSegment(secret: string, bodySegment: string): string {
  return createHmac('sha256', secret).update(bodySegment, 'utf8').digest('base64url')
}

export function signWidgetToken({ secret, payload }: SignWidgetTokenInput): string {
  if (!secret) throw new Error('Widget token signing secret is required')

  const ttlSeconds = payload.ttlSeconds ?? DEFAULT_WIDGET_TOKEN_TTL_SECONDS
  const claims: WidgetTokenPayload = {
    workspaceId: payload.workspaceId,
    contactId: payload.contactId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    ...(payload.anonymousToken ? { anonymousToken: payload.anonymousToken } : {})
  }

  const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  const signature = signSegment(secret, body)
  return `sw1.${body}.${signature}`
}

export function verifyWidgetToken({
  secret,
  token
}: VerifyWidgetTokenInput): WidgetTokenPayload | null {
  if (!secret || !token) return null

  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'sw1') return null

  const body = parts[1]
  const signature = parts[2]
  if (!body || !signature) return null

  const expectedSig = signSegment(secret, body)
  const expectedBuf = Buffer.from(expectedSig, 'utf8')
  const providedBuf = Buffer.from(signature, 'utf8')
  if (expectedBuf.length !== providedBuf.length) return null
  if (!timingSafeEqual(expectedBuf, providedBuf)) return null

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<WidgetTokenPayload>
    if (
      typeof parsed.workspaceId !== 'string' ||
      typeof parsed.contactId !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null

    return {
      workspaceId: parsed.workspaceId,
      contactId: parsed.contactId,
      exp: parsed.exp,
      ...(typeof parsed.anonymousToken === 'string'
        ? { anonymousToken: parsed.anonymousToken }
        : {})
    }
  } catch {
    return null
  }
}
