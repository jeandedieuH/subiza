import type { IncomingMessage, ServerResponse } from 'node:http'
import { createConnection } from 'node:net'
import { resolve } from 'node:path'
import { lingui } from '@lingui/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, lazyPlugins, loadEnv, type ProxyOptions } from 'vite-plus'

const DEFAULT_API_TARGET = 'http://127.0.0.1:3001'
const BACKEND_WAIT_TIMEOUT_MS = 8_000
const BACKEND_POLL_INTERVAL_MS = 150
const PROBE_TIMEOUT_MS = 500
const UNREACHABLE_WARN_COOLDOWN_MS = 5_000

/**
 * Resolves the proxy target URL from VITE_SERVER_URL or the local default.
 * Rewrites `localhost` to `127.0.0.1` so Node connects directly over IPv4
 * instead of probing `::1` first via happy-eyeballs and emitting AggregateError.
 */
function resolveProxyTarget(rawUrl?: string): URL {
  const url = new URL(rawUrl?.trim() || DEFAULT_API_TARGET)
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
  return url
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === '::1' || hostname === 'localhost'
}

/** Checks whether the target host/port is currently accepting TCP connections. */
function probeTcp(host: string, port: number): Promise<boolean> {
  return new Promise((resolveProbe) => {
    let settled = false
    const socket = createConnection({ host, port })

    const finish = (reachable: boolean) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolveProbe(reachable)
    }

    socket.setTimeout(PROBE_TIMEOUT_MS)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

/**
 * Waits briefly for a local @subiza/server instance during concurrent startup or
 * `bun --watch` restarts, returning a clean 503 JSON response instead of a 502
 * and `AggregateError [ECONNREFUSED]` spam if the backend remains down.
 */
function createBackendBypass(targetUrl: URL): ProxyOptions['bypass'] {
  if (!isLoopbackHost(targetUrl.hostname)) return undefined

  const host = targetUrl.hostname
  const port = Number(targetUrl.port) || (targetUrl.protocol === 'https:' ? 443 : 80)
  let pendingWait: Promise<boolean> | null = null
  let lastWarnAt = 0

  function ensureReachable(): Promise<boolean> {
    if (pendingWait) return pendingWait

    // Coalesce concurrent requests onto one TCP poll loop while the server boots.
    pendingWait = (async () => {
      if (await probeTcp(host, port)) return true
      const deadline = Date.now() + BACKEND_WAIT_TIMEOUT_MS
      while (Date.now() < deadline) {
        await delay(BACKEND_POLL_INTERVAL_MS)
        if (await probeTcp(host, port)) return true
      }
      return false
    })().finally(() => {
      pendingWait = null
    })

    return pendingWait
  }

  return async function waitForBackend(
    req: IncomingMessage,
    res: ServerResponse | undefined
  ): Promise<string | false | undefined> {
    let reachable: boolean

    if (res) {
      // Watch `res` close (not `req`, which fires immediately on GET in Node 16+)
      // so aborted browser requests stop waiting promptly.
      let onClose: (() => void) | undefined
      try {
        const closedEarly = new Promise<boolean>((resolveClose) => {
          onClose = () => {
            if (!res.writableEnded) resolveClose(false)
          }
          res.once('close', onClose)
        })
        reachable = await Promise.race([ensureReachable(), closedEarly])
      } finally {
        if (onClose) res.off('close', onClose)
      }
    } else {
      reachable = await ensureReachable()
    }

    if (reachable) {
      if (res && (res.destroyed || res.writableEnded)) return req.url ?? '/'
      return undefined
    }

    if (!res) return false
    if (res.destroyed || res.writableEnded) return req.url ?? '/'

    const now = Date.now()
    if (now - lastWarnAt >= UNREACHABLE_WARN_COOLDOWN_MS) {
      lastWarnAt = now
      console.warn(
        `[vite+] Backend server at ${targetUrl.origin} is unreachable (ECONNREFUSED). Start it with \`bun run dev\` or \`bun run dev:server\`.`
      )
    }

    res.writeHead(503, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        error: 'Subiza API server is not reachable. Start @subiza/server and retry.'
      })
    )
    return req.url ?? '/'
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  const targetUrl = resolveProxyTarget(env.VITE_SERVER_URL)
  const target = targetUrl.origin
  const bypass = createBackendBypass(targetUrl)

  const createProxyEntry = (extra?: Partial<ProxyOptions>): ProxyOptions => ({
    target,
    changeOrigin: true,
    ...(bypass ? { bypass } : {}),
    ...extra
  })

  return {
    plugins: lazyPlugins(() => [react(), tailwindcss(), lingui({ macroTransform: true })]),
    resolve: {
      alias: {
        '@': resolve(import.meta.dirname, './src')
      }
    },
    server: {
      port: 3000,
      proxy: {
        '/api': createProxyEntry(),
        '/health': createProxyEntry(),
        '/widget': createProxyEntry(),
        '/ws': createProxyEntry({ ws: true })
      }
    }
  }
})
