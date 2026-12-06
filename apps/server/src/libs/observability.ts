import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { AppEnv } from '@subiza/env/server'
import type { AppLogger } from './logger'

interface MetricBucket {
  method: string
  route: string
  statusClass: string
  count: number
  durationMsSum: number
}

interface RequestTraceContext {
  requestId: string
  traceId: string
  spanId: string
  startedAtNs: bigint
  startedAtUnixNs: bigint
  method: string
  route: string
}

const MAX_METRIC_BUCKETS = 500
const MAX_IN_FLIGHT_SPANS = 32
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,128}$/
const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PUBLIC_ID_SEGMENT_RE = /^[a-z]{1,16}_[0-9A-Za-z_-]{8,}$/

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

function escapePromLabel(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')
}

export function normalizeRouteGroup(pathname: string): string {
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .slice(0, 4)
    .map((seg) => {
      if (UUID_SEGMENT_RE.test(seg) || PUBLIC_ID_SEGMENT_RE.test(seg) || /^\d+$/.test(seg)) {
        return ':id'
      }
      return seg
    })
  return `/${segments.join('/')}`
}

function resolveTraceEndpoint(rawEndpoint: string | undefined): string | null {
  const trimmed = rawEndpoint?.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const base = trimmed.replace(/\/+$/, '')
    return base.endsWith('/v1/traces') ? base : `${base}/v1/traces`
  } catch {
    return null
  }
}

export function createObservability({
  env,
  logger
}: {
  env: Pick<AppEnv, 'NODE_ENV' | 'METRICS_BEARER_TOKEN' | 'OTEL_EXPORTER_OTLP_ENDPOINT'>
  logger: AppLogger
}) {
  const requestContexts = new WeakMap<Request, RequestTraceContext>()
  const buckets = new Map<string, MetricBucket>()
  const tracesEndpoint = resolveTraceEndpoint(env.OTEL_EXPORTER_OTLP_ENDPOINT)
  const expectedTokenDigest = env.METRICS_BEARER_TOKEN
    ? sha256Digest(env.METRICS_BEARER_TOKEN)
    : null
  let inFlightSpans = 0

  function startRequest(request: Request): RequestTraceContext {
    const existing = requestContexts.get(request)
    if (existing) return existing

    const incomingId = request.headers.get('x-request-id')?.trim()
    const requestId =
      incomingId && SAFE_REQUEST_ID_RE.test(incomingId) ? incomingId : crypto.randomUUID()
    const pathname = new URL(request.url).pathname
    const ctx: RequestTraceContext = {
      requestId,
      traceId: randomBytes(16).toString('hex'),
      spanId: randomBytes(8).toString('hex'),
      startedAtNs: process.hrtime.bigint(),
      startedAtUnixNs: BigInt(Date.now()) * 1_000_000n,
      method: request.method.toUpperCase(),
      route: normalizeRouteGroup(pathname)
    }
    requestContexts.set(request, ctx)
    return ctx
  }

  function finishRequest(request: Request, statusCode: number): void {
    const ctx = requestContexts.get(request)
    if (!ctx) return
    requestContexts.delete(request)

    const elapsedNs = process.hrtime.bigint() - ctx.startedAtNs
    const elapsedMs = Number(elapsedNs) / 1_000_000
    const statusClass = `${Math.floor(statusCode / 100)}xx`
    const key = `${ctx.method}|${ctx.route}|${statusClass}`

    let bucket = buckets.get(key)
    if (!bucket) {
      if (buckets.size >= MAX_METRIC_BUCKETS) {
        const overflowKey = `${ctx.method}|/other|${statusClass}`
        bucket = buckets.get(overflowKey)
        if (!bucket) {
          bucket = {
            method: ctx.method,
            route: '/other',
            statusClass,
            count: 0,
            durationMsSum: 0
          }
          buckets.set(overflowKey, bucket)
        }
      } else {
        bucket = {
          method: ctx.method,
          route: ctx.route,
          statusClass,
          count: 0,
          durationMsSum: 0
        }
        buckets.set(key, bucket)
      }
    }
    bucket.count += 1
    bucket.durationMsSum += Math.max(0, elapsedMs)

    if (
      tracesEndpoint &&
      !ctx.route.startsWith('/health') &&
      ctx.route !== '/metrics' &&
      inFlightSpans < MAX_IN_FLIGHT_SPANS
    ) {
      inFlightSpans += 1
      const endedAtUnixNs = ctx.startedAtUnixNs + elapsedNs
      const payload = {
        resourceSpans: [
          {
            resource: {
              attributes: [{ key: 'service.name', value: { stringValue: 'subiza-server' } }]
            },
            scopeSpans: [
              {
                spans: [
                  {
                    traceId: ctx.traceId,
                    spanId: ctx.spanId,
                    name: `${ctx.method} ${ctx.route}`,
                    kind: 2,
                    startTimeUnixNano: ctx.startedAtUnixNs.toString(),
                    endTimeUnixNano: endedAtUnixNs.toString(),
                    attributes: [
                      { key: 'http.request.method', value: { stringValue: ctx.method } },
                      { key: 'url.path', value: { stringValue: ctx.route } },
                      { key: 'http.response.status_code', value: { intValue: String(statusCode) } },
                      { key: 'http.request.id', value: { stringValue: ctx.requestId } }
                    ],
                    status: statusCode >= 500 ? { code: 2 } : { code: 1 }
                  }
                ]
              }
            ]
          }
        ]
      }
      void fetch(tracesEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(2_000)
      })
        .catch((err) => {
          logger.debug(
            { err: err instanceof Error ? err.message : String(err) },
            'OTLP span export failed'
          )
        })
        .finally(() => {
          inFlightSpans = Math.max(0, inFlightSpans - 1)
        })
    }
  }

  function isMetricsAuthorized(request: Request): boolean {
    if (expectedTokenDigest) {
      const authHeader = request.headers.get('authorization')?.trim()
      if (!authHeader?.toLowerCase().startsWith('bearer ')) return false
      const presented = authHeader.slice(7).trim()
      if (!presented) return false
      return timingSafeEqual(sha256Digest(presented), expectedTokenDigest)
    }

    if (env.NODE_ENV !== 'production') return true

    // Without a bearer token in production, reject proxied/external requests so only direct
    // private-network scrapes can read runtime metrics.
    if (
      request.headers.get('x-forwarded-for') ||
      request.headers.get('forwarded') ||
      request.headers.get('x-real-ip')
    ) {
      return false
    }
    return true
  }

  function renderPrometheusMetrics(): string {
    const lines: string[] = [
      '# HELP subiza_http_requests_total Total HTTP requests handled by subiza-server',
      '# TYPE subiza_http_requests_total counter'
    ]
    for (const bucket of buckets.values()) {
      lines.push(
        `subiza_http_requests_total{method="${escapePromLabel(bucket.method)}",route="${escapePromLabel(bucket.route)}",status="${escapePromLabel(bucket.statusClass)}"} ${bucket.count}`
      )
    }

    lines.push(
      '# HELP subiza_http_request_duration_ms_sum Cumulative HTTP request duration in milliseconds',
      '# TYPE subiza_http_request_duration_ms_sum counter'
    )
    for (const bucket of buckets.values()) {
      lines.push(
        `subiza_http_request_duration_ms_sum{method="${escapePromLabel(bucket.method)}",route="${escapePromLabel(bucket.route)}",status="${escapePromLabel(bucket.statusClass)}"} ${bucket.durationMsSum.toFixed(3)}`
      )
    }

    lines.push(
      '# HELP subiza_process_uptime_seconds Process uptime in seconds',
      '# TYPE subiza_process_uptime_seconds gauge',
      `subiza_process_uptime_seconds ${process.uptime().toFixed(2)}`
    )
    const mem = process.memoryUsage()
    lines.push(
      '# HELP subiza_process_resident_memory_bytes Resident set size in bytes',
      '# TYPE subiza_process_resident_memory_bytes gauge',
      `subiza_process_resident_memory_bytes ${mem.rss}`
    )
    return `${lines.join('\n')}\n`
  }

  return {
    startRequest,
    finishRequest,
    isMetricsAuthorized,
    renderPrometheusMetrics
  }
}
