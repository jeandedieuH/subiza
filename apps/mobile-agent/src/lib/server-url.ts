export const DEFAULT_CLOUD_URL = 'https://app.subiza.xyz'

const LOCAL_DEV_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2', '::1'])

function isPrivateOrDevHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (LOCAL_DEV_HOSTS.has(lower) || lower.endsWith('.local')) return true
  // RFC1918 LAN IPv4 ranges for local self-hosted dev servers
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(lower)) return true
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(lower)) return true
  return false
}

/**
 * Normalizes a Subiza Cloud or self-hosted server URL.
 * - Defaults blank input to `https://app.subiza.xyz`.
 * - Enforces `https://` for public hosts while allowing `http://` on local/LAN dev hosts.
 * - Strips trailing slashes and query/hash fragments.
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_CLOUD_URL

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
  const candidate = hasScheme ? trimmed : `https://${trimmed}`

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('Please enter a valid Subiza server URL (e.g. https://support.acme.com)')
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Server URL must use https:// or http://')
  }

  if (parsed.protocol === 'http:' && !isPrivateOrDevHost(parsed.hostname)) {
    throw new Error('Self-hosted production servers must use HTTPS (TLS)')
  }

  return parsed.origin
}

/** Builds the authenticated `/ws/agent` WebSocket URL for a Subiza instance. */
export function buildAgentWsUrl(
  serverUrl: string,
  workspaceId: string,
  token?: string | null
): string {
  const base = new URL(normalizeServerUrl(serverUrl))
  const protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
  const params = new URLSearchParams({ workspaceId })
  if (token) params.set('token', token)
  return `${protocol}//${base.host}/ws/agent?${params.toString()}`
}
