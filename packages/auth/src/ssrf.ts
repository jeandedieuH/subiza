import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'

function ipv4ToInt(ip: string): number {
  const octets = ip.split('.').map((part) => Number.parseInt(part, 10))
  const [a = 0, b = 0, c = 0, d = 0] = octets
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

function intToIpv4(value: number): string {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join(
    '.'
  )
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

function isPrivateIpv4(ip: string): boolean {
  return PRIVATE_IPV4_CIDRS.some(([base, prefix]) => isIpv4InCidr(ip, base, prefix))
}

function stripIpv6Brackets(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  return trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
}

function parseIpv6ToBigInt(rawIp: string): bigint | null {
  const ip = stripIpv6Brackets(rawIp)
  if (isIP(ip) !== 6) return null

  const zoneIdx = ip.indexOf('%')
  if (zoneIdx !== -1) return null

  const parts = ip.split('::')
  if (parts.length > 2) return null

  const expandSide = (side: string): number[] | null => {
    if (!side) return []
    const tokens = side.split(':')
    const out: number[] = []
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (!token) return null
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || isIP(token) !== 4) return null
        const v4 = ipv4ToInt(token)
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      } else {
        const parsed = Number.parseInt(token, 16)
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 0xffff) return null
        out.push(parsed)
      }
    }
    return out
  }

  const head = expandSide(parts[0] ?? '')
  if (!head) return null

  let groups: number[]
  if (parts.length === 2) {
    const tail = expandSide(parts[1] ?? '')
    if (!tail) return null
    const missing = 8 - (head.length + tail.length)
    if (missing < 1) return null
    groups = [...head, ...new Array<number>(missing).fill(0), ...tail]
  } else {
    if (head.length !== 8) return null
    groups = head
  }

  let result = 0n
  for (const group of groups) {
    result = (result << 16n) | BigInt(group)
  }
  return result
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = stripIpv6Brackets(rawIp)
  const version = isIP(ip)
  if (version === 0) return true

  if (version === 4) {
    return isPrivateIpv4(ip)
  }

  const v6 = parseIpv6ToBigInt(ip)
  if (v6 === null) return true

  // Unspecified (::/128) and loopback (::1/128)
  if (v6 === 0n || v6 === 1n) return true

  const top16 = Number((v6 >> 112n) & 0xffffn)
  const top32 = Number((v6 >> 96n) & 0xffffffffn)
  const top64 = v6 >> 64n

  // Unique local fc00::/7
  if ((top16 & 0xfe00) === 0xfc00) return true
  // Link-local fe80::/10
  if ((top16 & 0xffc0) === 0xfe80) return true
  // Multicast ff00::/8
  if ((top16 & 0xff00) === 0xff00) return true
  // Discard-only 100::/64
  if (top64 === 0x0100_0000_0000_0000n) return true
  // Documentation 2001:db8::/32
  if (top32 === 0x20010db8) return true

  // IPv4-mapped (::ffff:0:0/96), IPv4-compatible (::/96), IPv4-translated (::ffff:0:0:0/96), NAT64 (64:ff9b::/96 & 64:ff9b:1::/48)
  const upper96 = v6 >> 32n
  if (
    upper96 === 0xffffn ||
    upper96 === 0n ||
    upper96 === 0xffff_0000_0000n ||
    upper96 === 0x0064_ff9b_0000_0000_0000_0000n ||
    top64 >> 16n === 0x0064_ff9b_0001n
  ) {
    const embeddedV4 = Number(v6 & 0xffff_ffffn)
    return isPrivateIpv4(intToIpv4(embeddedV4))
  }

  // 6to4 (2002::/16) embeds an IPv4 address in bits [16..48)
  if (top16 === 0x2002) {
    const embeddedV4 = Number((v6 >> 80n) & 0xffff_ffffn)
    return isPrivateIpv4(intToIpv4(embeddedV4))
  }

  return false
}

export function parseAllowlist(raw: string | undefined): Set<string> {
  const entries = new Set<string>()
  if (!raw) return entries

  for (const item of raw.split(',')) {
    const trimmed = stripIpv6Brackets(item)
    if (trimmed) entries.add(trimmed)
  }
  return entries
}

export interface AssertSafeOutboundUrlInput {
  url: string
  allowlist?: string | undefined
}

export interface SafeOutboundTarget {
  parsedUrl: URL
  resolvedAddress: string
  family: 4 | 6
  allowlisted: boolean
}

/**
 * Resolves DNS and blocks private, loopback, and cloud-metadata IP targets
 * unless explicitly permitted in SUBIZA_SSRF_ALLOWLIST for self-hosted internal services.
 */
export async function assertSafeOutboundUrl({
  url,
  allowlist
}: AssertSafeOutboundUrlInput): Promise<SafeOutboundTarget> {
  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  } catch {
    throw new Error('Invalid outbound URL')
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error(`Unsupported outbound URL protocol: ${parsedUrl.protocol}`)
  }

  const hostname = stripIpv6Brackets(parsedUrl.hostname)
  const allowed = parseAllowlist(allowlist)
  const ipVersion = isIP(hostname)

  if (allowed.has(hostname)) {
    return {
      parsedUrl,
      resolvedAddress: hostname,
      family: ipVersion === 6 ? 6 : 4,
      allowlisted: true
    }
  }

  if (ipVersion !== 0) {
    if (isPrivateIp(hostname)) {
      throw new Error(`Blocked private or reserved IP target: ${hostname}`)
    }
    return {
      parsedUrl,
      resolvedAddress: hostname,
      family: ipVersion === 6 ? 6 : 4,
      allowlisted: false
    }
  }

  const records = await lookup(hostname, { all: true, verbatim: true })
  if (records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for ${hostname}`)
  }

  for (const record of records) {
    const normalized = stripIpv6Brackets(record.address)
    if (isPrivateIp(normalized) && !allowed.has(normalized)) {
      throw new Error(`Blocked SSRF target ${hostname} resolving to private IP ${record.address}`)
    }
  }

  const first = records[0]
  if (!first) throw new Error(`Unable to resolve ${hostname}`)

  return {
    parsedUrl,
    resolvedAddress: stripIpv6Brackets(first.address),
    family: first.family === 6 ? 6 : 4,
    allowlisted: false
  }
}

export interface SafeOutboundFetchOptions {
  allowlist?: string | undefined
  maxRedirects?: number
  maxBytes?: number
  headers?: Record<string, string>
  timeoutMs?: number
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'
  body?: string | Uint8Array | undefined
  signal?: AbortSignal | undefined
}

const SENSITIVE_HEADER_PATTERN = /^(authorization|cookie|proxy-authorization|x-api-key)$/i
const SENSITIVE_HEADER_SUBSTRING = /(key|token|secret|auth|sig)/i

function stripSensitiveHeadersCrossOrigin(headers: Record<string, string>): void {
  for (const name of Object.keys(headers)) {
    if (SENSITIVE_HEADER_PATTERN.test(name) || SENSITIVE_HEADER_SUBSTRING.test(name)) {
      delete headers[name]
    }
  }
}

function createPinnedLookup(
  target: SafeOutboundTarget
): NonNullable<http.RequestOptions['lookup']> | undefined {
  if (isIP(target.resolvedAddress) === 0) return undefined

  return ((_hostname, opts, cb) => {
    const callback = typeof opts === 'function' ? opts : cb
    const all = typeof opts === 'object' && opts !== null && Boolean(opts.all)
    if (all) {
      ;(
        callback as (
          err: NodeJS.ErrnoException | null,
          addresses: Array<{ address: string; family: number }>
        ) => void
      )(null, [{ address: target.resolvedAddress, family: target.family }])
    } else {
      ;(callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
        null,
        target.resolvedAddress,
        target.family
      )
    }
  }) as NonNullable<http.RequestOptions['lookup']>
}

function toResponseHeaders(rawHeaders: http.IncomingHttpHeaders): Headers {
  const headers = new Headers()
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item)
    } else {
      headers.set(key, value)
    }
  }
  return headers
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

interface SingleHopResult {
  status: number
  statusText: string
  headers: Headers
  stream: ReadableStream<Uint8Array>
  abort: () => void
}

function performPinnedHttpRequest({
  target,
  method,
  headers,
  body,
  timeoutMs,
  signal
}: {
  target: SafeOutboundTarget
  method: string
  headers: Record<string, string>
  body?: string | Uint8Array | undefined
  timeoutMs: number
  signal?: AbortSignal | undefined
}): Promise<SingleHopResult> {
  return new Promise((resolveHop, rejectHop) => {
    if (signal?.aborted) {
      rejectHop(signal.reason instanceof Error ? signal.reason : new Error('Request aborted'))
      return
    }

    const { parsedUrl } = target
    const isHttps = parsedUrl.protocol === 'https:'
    const transport = isHttps ? https : http
    const hostname = stripIpv6Brackets(parsedUrl.hostname)
    const port = parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : isHttps ? 443 : 80
    const pinnedLookup = createPinnedLookup(target)
    const requestHeaders: Record<string, string> = {
      'user-agent': 'SubizaKnowledgeBot/1.0',
      ...headers
    }

    let settled = false
    const reqOptions: https.RequestOptions = {
      protocol: parsedUrl.protocol,
      hostname,
      port,
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers: requestHeaders,
      ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
      ...(isHttps && isIP(hostname) === 0 ? { servername: hostname } : {})
    }

    const req = transport.request(reqOptions, (res) => {
      if (settled) return
      settled = true

      const status = res.statusCode ?? 502
      const statusText = res.statusMessage ?? ''
      const responseHeaders = toResponseHeaders(res.headers)

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false
          const cleanup = () => {
            res.removeAllListeners('data')
            res.removeAllListeners('end')
            res.removeAllListeners('error')
            res.removeAllListeners('close')
            signal?.removeEventListener('abort', onAbort)
          }
          const onAbort = () => {
            if (closed) return
            closed = true
            cleanup()
            req.destroy()
            controller.error(
              signal?.reason instanceof Error ? signal.reason : new Error('Request aborted')
            )
          }
          signal?.addEventListener('abort', onAbort, { once: true })

          res.on('data', (chunk: Buffer | Uint8Array) => {
            if (closed) return
            controller.enqueue(new Uint8Array(chunk))
          })
          res.on('end', () => {
            if (closed) return
            closed = true
            cleanup()
            controller.close()
          })
          res.on('error', (err) => {
            if (closed) return
            closed = true
            cleanup()
            controller.error(err)
          })
          res.on('close', () => {
            if (!closed && !res.complete) {
              closed = true
              cleanup()
              controller.error(new Error('Upstream response stream closed prematurely'))
            }
          })
        },
        cancel() {
          req.destroy()
        }
      })

      resolveHop({
        status,
        statusText,
        headers: responseHeaders,
        stream,
        abort: () => req.destroy()
      })
    })

    const onAbort = () => {
      if (!settled) {
        settled = true
        req.destroy()
        rejectHop(signal?.reason instanceof Error ? signal.reason : new Error('Request aborted'))
      }
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    req.setTimeout(timeoutMs, () => {
      if (!settled) {
        settled = true
        req.destroy()
        rejectHop(new Error(`Outbound request timed out after ${timeoutMs}ms`))
      } else {
        req.destroy()
      }
    })

    req.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort)
      if (!settled) {
        settled = true
        rejectHop(err)
      }
    })

    if (body !== undefined && method !== 'GET' && method !== 'HEAD') {
      req.write(typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body))
    }
    req.end()
  })
}

async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  abort: () => void
): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue

      total += value.byteLength
      if (total > maxBytes) {
        abort()
        await reader.cancel().catch(() => undefined)
        throw new Error(`Outbound response exceeds ${maxBytes} byte safety limit`)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function executeRedirectAwareRequest(
  inputUrl: string,
  options: SafeOutboundFetchOptions = {}
): Promise<{ hop: SingleHopResult; finalUrl: string; maxBytes: number }> {
  const maxRedirects = options.maxRedirects ?? 4
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024
  const timeoutMs = options.timeoutMs ?? 15_000
  let currentUrl = inputUrl
  let currentMethod = options.method ?? 'GET'
  let currentBody = options.body
  const currentHeaders: Record<string, string> = { ...options.headers }

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const target = await assertSafeOutboundUrl({
      url: currentUrl,
      allowlist: options.allowlist
    })

    const hop = await performPinnedHttpRequest({
      target,
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      timeoutMs,
      signal: options.signal
    })

    if ([301, 302, 303, 307, 308].includes(hop.status)) {
      const location = hop.headers.get('location')
      hop.abort()
      await hop.stream.cancel().catch(() => undefined)
      if (!location) throw new Error(`Redirect from ${currentUrl} did not include a location`)

      const nextUrl = new URL(location, target.parsedUrl)
      if (nextUrl.origin !== target.parsedUrl.origin) {
        stripSensitiveHeadersCrossOrigin(currentHeaders)
      }
      if (
        [301, 302, 303].includes(hop.status) &&
        currentMethod !== 'GET' &&
        currentMethod !== 'HEAD'
      ) {
        currentMethod = 'GET'
        currentBody = undefined
        for (const name of Object.keys(currentHeaders)) {
          if (name.toLowerCase() === 'content-length' || name.toLowerCase() === 'content-type') {
            delete currentHeaders[name]
          }
        }
      }
      currentUrl = nextUrl.toString()
      continue
    }

    const declaredLength = hop.headers.get('content-length')
    if (declaredLength) {
      const parsedLen = Number.parseInt(declaredLength, 10)
      if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
        hop.abort()
        await hop.stream.cancel().catch(() => undefined)
        throw new Error(`Outbound response exceeds ${maxBytes} byte safety limit`)
      }
    }

    return { hop, finalUrl: target.parsedUrl.toString(), maxBytes }
  }

  throw new Error(`Outbound URL exceeded ${maxRedirects} redirects`)
}

/**
 * Fetch helper for user-configured outbound URLs. Pins the validated IP address
 * to prevent DNS rebinding, validates every redirect hop, strips sensitive headers
 * across origins, and enforces response byte caps while streaming.
 */
export async function safeOutboundFetch(
  inputUrl: string,
  options: SafeOutboundFetchOptions = {}
): Promise<{ response: Response; bytes: Uint8Array; finalUrl: string }> {
  const { hop, finalUrl, maxBytes } = await executeRedirectAwareRequest(inputUrl, options)
  const bytes = await readStreamWithLimit(hop.stream, maxBytes, hop.abort)
  const body = NULL_BODY_STATUSES.has(hop.status)
    ? null
    : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  const response = new Response(body, {
    status: hop.status,
    statusText: hop.statusText,
    headers: hop.headers
  })
  return { response, bytes, finalUrl }
}

/**
 * Creates a standard `fetch`-compatible wrapper that enforces Subiza's SSRF guard,
 * IP pinning, redirect validation, and streaming size caps for SDK transports (AI/MCP).
 */
export function createSsrfSafeFetch(
  defaults: Omit<SafeOutboundFetchOptions, 'method' | 'body' | 'signal' | 'headers'> = {}
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const reqUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const reqMethod = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase()
    const allowedMethod = (
      ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(reqMethod) ? reqMethod : 'GET'
    ) as Exclude<SafeOutboundFetchOptions['method'], undefined>

    const headers: Record<string, string> = {}
    if (input instanceof Request) {
      input.headers.forEach((value, key) => {
        headers[key] = value
      })
    }
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        headers[key] = value
      })
    }

    let body: string | Uint8Array | undefined
    if (init?.body !== undefined && init.body !== null) {
      if (typeof init.body === 'string') {
        body = init.body
      } else if (init.body instanceof Uint8Array) {
        body = init.body
      } else if (init.body instanceof ArrayBuffer) {
        body = new Uint8Array(init.body)
      } else {
        body = new Uint8Array(await new Response(init.body).arrayBuffer())
      }
    } else if (input instanceof Request && input.body) {
      body = new Uint8Array(await input.clone().arrayBuffer())
    }

    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const { hop, maxBytes } = await executeRedirectAwareRequest(reqUrl, {
      ...defaults,
      method: allowedMethod,
      headers,
      ...(body !== undefined ? { body } : {}),
      ...(signal ? { signal } : {})
    })

    if (NULL_BODY_STATUSES.has(hop.status)) {
      hop.abort()
      await hop.stream.cancel().catch(() => undefined)
      return new Response(null, {
        status: hop.status,
        statusText: hop.statusText,
        headers: hop.headers
      })
    }

    let readBytes = 0
    const reader = hop.stream.getReader()
    const boundedStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read()
        if (done) {
          controller.close()
          return
        }
        if (value) {
          readBytes += value.byteLength
          if (readBytes > maxBytes) {
            hop.abort()
            await reader.cancel().catch(() => undefined)
            controller.error(new Error(`Outbound response exceeds ${maxBytes} byte safety limit`))
            return
          }
          controller.enqueue(value)
        }
      },
      async cancel() {
        hop.abort()
        await reader.cancel().catch(() => undefined)
      }
    })

    return new Response(boundedStream, {
      status: hop.status,
      statusText: hop.statusText,
      headers: hop.headers
    })
  }) as typeof fetch
}
