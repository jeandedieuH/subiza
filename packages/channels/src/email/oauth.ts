import { createSsrfSafeFetch } from '@subiza/auth'

export type EmailOAuthProvider = 'email_oauth_gmail' | 'email_oauth_microsoft'

export interface EmailOAuthConnectionConfig {
  provider: EmailOAuthProvider
  clientId: string
  clientSecret: string
  tenantId?: string | undefined
  refreshToken: string
  accessToken?: string | undefined
  accessTokenExpiresAt?: string | undefined
  emailAddress: string
  fromName?: string | undefined
  replyDomain: string
  scopes: string[]
}

export interface OAuthTokenResponse {
  accessToken: string
  refreshToken?: string | undefined
  expiresAt: Date
  scope?: string | undefined
  tokenType?: string | undefined
  idToken?: string | undefined
}

type Fetcher = typeof fetch

const PROVIDER_ENDPOINTS: Record<
  EmailOAuthProvider,
  { authorize: string; token: string; scopes: string[] }
> = {
  email_oauth_gmail: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email', 'profile', 'https://mail.google.com/']
  },
  email_oauth_microsoft: {
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: [
      'openid',
      'email',
      'profile',
      'offline_access',
      'https://outlook.office.com/IMAP.AccessAsUser.All',
      'https://outlook.office.com/SMTP.Send'
    ]
  }
}

function endpointsFor(provider: EmailOAuthProvider, tenantId?: string | null) {
  const base = PROVIDER_ENDPOINTS[provider]
  if (provider === 'email_oauth_microsoft' && tenantId) {
    return {
      ...base,
      authorize: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize`,
      token: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`
    }
  }
  return base
}

/** Builds a provider authorization URL. The caller owns state signing and CSRF validation. */
export function buildEmailOAuthAuthorizationUrl({
  provider,
  clientId,
  redirectUri,
  state,
  tenantId,
  scopes
}: {
  provider: EmailOAuthProvider
  clientId: string
  redirectUri: string
  state: string
  tenantId?: string | undefined
  scopes?: string[] | undefined
}): string {
  const endpoints = endpointsFor(provider, tenantId)
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (scopes ?? endpoints.scopes).join(' '),
    state
  })
  if (provider === 'email_oauth_gmail') {
    params.set('access_type', 'offline')
    params.set('prompt', 'consent')
  } else {
    params.set('response_mode', 'query')
  }
  return `${endpoints.authorize}?${params.toString()}`
}

async function tokenRequest<T>({
  provider,
  tenantId,
  form,
  fetcher
}: {
  provider: EmailOAuthProvider
  tenantId?: string | null | undefined
  form: URLSearchParams
  fetcher?: Fetcher | undefined
}): Promise<T> {
  const resolvedFetcher =
    fetcher ??
    (createSsrfSafeFetch({
      allowlist: process.env.SUBIZA_SSRF_ALLOWLIST,
      maxRedirects: 0
    }) as Fetcher)
  const res = await resolvedFetcher(endpointsFor(provider, tenantId).token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000)
  })
  const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok) {
    throw new Error(
      `OAuth token request failed: ${String(payload?.error_description ?? payload?.error ?? `HTTP ${res.status}`)}`
    )
  }
  return payload as T
}

function normalizeTokenResponse(payload: Record<string, unknown>): OAuthTokenResponse {
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : ''
  if (!accessToken) throw new Error('OAuth provider did not return an access token')
  const expiresIn = Number(payload.expires_in ?? 3600)
  return {
    accessToken,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : undefined,
    expiresAt: new Date(Date.now() + (Number.isFinite(expiresIn) ? expiresIn : 3600) * 1000),
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
    tokenType: typeof payload.token_type === 'string' ? payload.token_type : undefined,
    idToken: typeof payload.id_token === 'string' ? payload.id_token : undefined
  }
}

export async function exchangeEmailOAuthCode({
  provider,
  clientId,
  clientSecret,
  tenantId,
  code,
  redirectUri,
  fetcher
}: {
  provider: EmailOAuthProvider
  clientId: string
  clientSecret: string
  tenantId?: string | undefined
  code: string
  redirectUri: string
  fetcher?: Fetcher | undefined
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  })
  return normalizeTokenResponse(await tokenRequest({ provider, tenantId, form, fetcher }))
}

export async function refreshEmailOAuthAccessToken({
  provider,
  clientId,
  clientSecret,
  tenantId,
  refreshToken,
  fetcher
}: {
  provider: EmailOAuthProvider
  clientId: string
  clientSecret: string
  tenantId?: string | undefined
  refreshToken: string
  fetcher?: Fetcher | undefined
}): Promise<OAuthTokenResponse> {
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  })
  return normalizeTokenResponse(await tokenRequest({ provider, tenantId, form, fetcher }))
}

/** Returns whether a token should be refreshed, using a conservative clock-skew window. */
export function shouldRefreshOAuthToken({
  expiresAt,
  now = new Date(),
  skewMs = 60_000
}: {
  expiresAt: string | Date | null | undefined
  now?: Date
  skewMs?: number
}): boolean {
  if (!expiresAt) return true
  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
  if (Number.isNaN(expiry.getTime())) return true
  return expiry.getTime() - now.getTime() <= skewMs
}
