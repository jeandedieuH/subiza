import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

function ipv4ToInt(ip: string): number {
  const octets = ip.split('.').map((part) => Number.parseInt(part, 10))
  const [a = 0, b = 0, c = 0, d = 0] = octets
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

function isIpv4InCidr(ip: string, base: string, prefixLen: number): boolean {
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask)
}

const PRIVATE_IPV4_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
]

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase()
  const version = isIP(ip)
  if (version === 0) return true

  if (version === 4) {
    return PRIVATE_IPV4_CIDRS.some(([base, prefix]) => isIpv4InCidr(ip, base, prefix))
  }

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length)
    if (isIP(mapped) === 4) return isPrivateIp(mapped)
  }

  // Loopback, unspecified, unique-local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (ip === '::' || ip === '::1') return true
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true
  if (
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb')
  ) {
    return true
  }
  if (ip.startsWith('ff')) return true

  return false
}

export function parseAllowlist(raw: string | undefined): Set<string> {
  const entries = new Set<string>()
  if (!raw) return entries

  for (const item of raw.split(',')) {
    const trimmed = item.trim().toLowerCase()
    if (trimmed) entries.add(trimmed)
  }
  return entries
}

export interface AssertSafeOutboundUrlInput {
  url: string
  allowlist?: string | undefined
}

/**
 * Resolves DNS and blocks private, loopback, and cloud-metadata IP targets
 * unless explicitly permitted in SUBIZA_SSRF_ALLOWLIST for self-hosted internal services.
 */
export async function assertSafeOutboundUrl({
  url,
  allowlist
}: AssertSafeOutboundUrlInput): Promise<{ parsedUrl: URL; resolvedAddress: string }> {
  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  } catch {
    throw new Error('Invalid outbound URL')
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error(`Unsupported outbound URL protocol: ${parsedUrl.protocol}`)
  }

  const hostname = parsedUrl.hostname.toLowerCase()
  const allowed = parseAllowlist(allowlist)
  if (allowed.has(hostname)) {
    return { parsedUrl, resolvedAddress: hostname }
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw new Error(`Blocked private or reserved IP target: ${hostname}`)
    }
    return { parsedUrl, resolvedAddress: hostname }
  }

  const records = await lookup(hostname, { all: true, verbatim: true })
  if (records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${hostname}`)
  }

  for (const record of records) {
    if (isPrivateIp(record.address) && !allowed.has(record.address.toLowerCase())) {
      throw new Error(`Blocked SSRF target ${hostname} resolving to private IP ${record.address}`)
    }
  }

  const first = records[0]
  if (!first) throw new Error(`Unable to resolve ${hostname}`)

  return { parsedUrl, resolvedAddress: first.address }
}

export interface SafeOutboundFetchOptions {
  allowlist?: string | undefined
  maxRedirects?: number
  maxBytes?: number
  headers?: Record<string, string>
  timeoutMs?: number
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: string
}

/**
 * Fetch helper for user-configured outbound URLs. Redirects are followed one at
 * a time because every hop must pass the same DNS/private-address validation.
 */
export async function safeOutboundFetch(
  inputUrl: string,
  options: SafeOutboundFetchOptions = {}
): Promise<{ response: Response; bytes: Uint8Array; finalUrl: string }> {
  const maxRedirects = options.maxRedirects ?? 4
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024
  let currentUrl = inputUrl
  const currentHeaders = { ...options.headers }

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const { parsedUrl } = await assertSafeOutboundUrl({
      url: currentUrl,
      allowlist: options.allowlist
    })
    const response = await fetch(parsedUrl, {
      method: options.method ?? 'GET',
      body: options.body ?? null,
      redirect: 'manual',
      headers: { 'user-agent': 'SubizaKnowledgeBot/1.0', ...currentHeaders },
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000)
    })

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new Error(`Redirect from ${currentUrl} did not include a location`)
      const nextUrl = new URL(location, parsedUrl)
      // Never forward credentials across an origin boundary when following redirects.
      if (nextUrl.origin !== parsedUrl.origin) {
        for (const name of Object.keys(currentHeaders)) {
          if (['authorization', 'cookie', 'proxy-authorization'].includes(name.toLowerCase())) {
            delete currentHeaders[name]
          }
        }
      }
      currentUrl = nextUrl.toString()
      continue
    }

    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > maxBytes) {
      throw new Error(`Outbound response exceeds ${maxBytes} byte safety limit`)
    }

    return { response, bytes, finalUrl: parsedUrl.toString() }
  }

  throw new Error(`Outbound URL exceeded ${maxRedirects} redirects`)
}
