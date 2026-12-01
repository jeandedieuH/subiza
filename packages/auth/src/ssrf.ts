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
