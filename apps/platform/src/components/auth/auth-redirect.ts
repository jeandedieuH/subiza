const POST_LOGIN_PATH_KEY = 'subiza_post_login_path'

export type KnownAuthErrorCode =
  | 'access_denied'
  | 'signup_disabled'
  | 'FORBIDDEN'
  | 'email_not_verified'
  | 'invalid_token'
  | 'INVALID_TOKEN'
  | 'token_expired'
  | 'EXPIRED_TOKEN'
  | 'account_not_linked'
  | 'unable_to_create_user'

const KNOWN_AUTH_ERROR_CODES = new Set<string>([
  'access_denied',
  'signup_disabled',
  'FORBIDDEN',
  'email_not_verified',
  'invalid_token',
  'INVALID_TOKEN',
  'token_expired',
  'EXPIRED_TOKEN',
  'account_not_linked',
  'unable_to_create_user'
])

/** Guards against open redirects by allowing only relative single-slash paths. */
export function isSafeInternalPath(path: string | null | undefined): path is string {
  if (!path) return false
  if (!path.startsWith('/') || path.startsWith('//')) return false
  if (path.includes('\\') || path.includes('\r') || path.includes('\n')) return false
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(path)) return false
  return true
}

export function savePostLoginPath(path: string): void {
  if (!isSafeInternalPath(path) || typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(POST_LOGIN_PATH_KEY, path)
  } catch {
    // Ignore storage failures (e.g. private browsing quotas)
  }
}

export function readPostLoginPath(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const stored = window.sessionStorage.getItem(POST_LOGIN_PATH_KEY)
    return isSafeInternalPath(stored) ? stored : null
  } catch {
    return null
  }
}

export function clearPostLoginPath(): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(POST_LOGIN_PATH_KEY)
  } catch {
    // Ignore storage failures
  }
}

export interface BuildAuthCallbackUrlInput {
  origin: string
  postLoginPath?: string | null | undefined
  selectedPlan?: string | null | undefined
}

/**
 * Computes the return URL passed to OAuth, magic-link, and email verification callbacks.
 * Prioritizes an explicit internal return path (e.g. an invitation link), then the pending plan.
 */
export function buildAuthCallbackUrl({
  origin,
  postLoginPath,
  selectedPlan
}: BuildAuthCallbackUrlInput): string {
  const normalizedOrigin = origin.replace(/\/$/, '')
  if (isSafeInternalPath(postLoginPath)) {
    return `${normalizedOrigin}${postLoginPath}`
  }
  if (selectedPlan) {
    return `${normalizedOrigin}/?plan=${encodeURIComponent(selectedPlan)}`
  }
  return normalizedOrigin
}

export interface AuthUrlError {
  code: string
  description: string | null
}

/** Extracts Better Auth / OAuth error parameters from a URL query string. */
export function extractAuthUrlError(search: string): AuthUrlError | null {
  const params = new URLSearchParams(search)
  const code = params.get('error')?.trim()
  if (!code) return null
  const description = params.get('error_description')?.trim() || null
  return { code, description }
}

export type ResolvedAuthError =
  | { kind: 'known'; code: KnownAuthErrorCode }
  | { kind: 'description'; message: string }
  | { kind: 'unknown' }

/**
 * Pure classifier for Better Auth callback error codes.
 * Kept macro-free so it can run directly under `bun test` without a bundler.
 */
export function classifyAuthErrorCode(
  code: string,
  description?: string | null
): ResolvedAuthError {
  if (KNOWN_AUTH_ERROR_CODES.has(code)) {
    return { kind: 'known', code: code as KnownAuthErrorCode }
  }
  const lower = code.toLowerCase()
  if (KNOWN_AUTH_ERROR_CODES.has(lower)) {
    return { kind: 'known', code: lower as KnownAuthErrorCode }
  }
  const trimmed = description?.trim()
  if (trimmed) {
    return { kind: 'description', message: trimmed }
  }
  return { kind: 'unknown' }
}
