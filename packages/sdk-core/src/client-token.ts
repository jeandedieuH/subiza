/**
 * Client-side decoding of `sw1` widget tokens.
 *
 * Tokens are `sw1.<base64url-json>.<hmac>` where the payload carries `exp`.
 * We never verify the signature here — the server does that — but reading the
 * expiry is safe for *scheduling renewal*: a corrupted payload at worst makes
 * the client renew slightly early or fall back to the reactive 401 path.
 *
 * Decoding is implemented in pure JS because React Native/Hermes does not
 * guarantee `atob` or `Buffer`.
 */

export interface SubizaTokenClaims {
  workspaceId: string
  contactId: string
  exp: number
  anonymousToken?: string
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function decodeBase64Url(segment: string): string | null {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/')
  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const char of base64) {
    const index = BASE64_CHARS.indexOf(char)
    if (index === -1) {
      if (char === '=') break
      return null
    }
    buffer = (buffer << 6) | index
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  // JSON payloads are UTF-8; ids inside are ASCII but be correct regardless.
  try {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
    }
    return bytes.map((byte) => String.fromCharCode(byte)).join('')
  } catch {
    return null
  }
}

/** Parses the payload of a `sw1` token. Returns null for malformed input. */
export function decodeSubizaToken(token: string): SubizaTokenClaims | null {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'sw1') return null
  const body = parts[1]
  if (!body) return null
  const json = decodeBase64Url(body)
  if (!json) return null
  try {
    const parsed = JSON.parse(json) as Partial<SubizaTokenClaims>
    if (
      typeof parsed.workspaceId !== 'string' ||
      typeof parsed.contactId !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null
    }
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

/** Seconds until the token expires; negative when already expired. */
export function tokenExpiresInSeconds(token: string, nowMs = Date.now()): number | null {
  const claims = decodeSubizaToken(token)
  if (!claims) return null
  return claims.exp - Math.floor(nowMs / 1000)
}
