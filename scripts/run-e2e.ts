import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const playwrightArgs = process.argv.slice(2)
const externalBaseUrl = process.env.E2E_BASE_URL
const e2ePort = Number(process.env.E2E_SERVER_PORT ?? 3100)
const e2eBaseUrl = `http://127.0.0.1:${e2ePort}`

function inheritedEnv(overrides: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value
  }
  return { ...env, ...overrides }
}

function withLoopbackAllowlist(raw: string | undefined): string {
  const entries = new Set(
    (raw ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
  )
  entries.add('127.0.0.1')
  return [...entries].join(',')
}

async function waitForServerReady({
  url,
  serverProcess,
  timeoutMs
}: {
  url: string
  serverProcess: ReturnType<typeof Bun.spawn>
  timeoutMs: number
}): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let lastError = 'server did not become ready'

  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`E2E server exited early with code ${serverProcess.exitCode}`)
    }

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) })
      if (response.ok) return
      lastError = `health check returned HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }

    await Bun.sleep(250)
  }

  throw new Error(`Timed out waiting for E2E server: ${lastError}`)
}

async function runPlaywright(baseUrl: string): Promise<number> {
  const playwright = Bun.spawn([process.execPath, 'x', 'playwright', 'test', ...playwrightArgs], {
    cwd: repoRoot,
    env: inheritedEnv({ E2E_BASE_URL: baseUrl }),
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit'
  })
  return playwright.exited
}

async function stopServer(serverProcess: ReturnType<typeof Bun.spawn>): Promise<void> {
  if (serverProcess.exitCode !== null) return
  serverProcess.kill()
  await Promise.race([serverProcess.exited, Bun.sleep(2_000)])
}

async function main(): Promise<void> {
  if (externalBaseUrl) {
    console.log(`Using external E2E server at ${externalBaseUrl}`)
    console.log(
      'Note: MCP loopback tests require SUBIZA_SSRF_ALLOWLIST to include 127.0.0.1 on that server.'
    )
    process.exitCode = await runPlaywright(externalBaseUrl)
    return
  }

  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is required for orchestrated E2E tests. Copy .env.example to .env and start Postgres first, or set E2E_BASE_URL to use an external server.'
    )
  }

  console.log(`Starting isolated E2E server at ${e2eBaseUrl}`)
  const serverProcess = Bun.spawn([process.execPath, 'apps/server/src/index.ts'], {
    cwd: repoRoot,
    env: inheritedEnv({
      // NODE_ENV must stay development here: test mode uses the in-memory job queue,
      // while these exit criteria specifically exercise pg-boss/pubsub orchestration.
      NODE_ENV: 'development',
      PORT: String(e2ePort),
      HOST: '127.0.0.1',
      APP_URL: e2eBaseUrl,
      PLATFORM_URL: e2eBaseUrl,
      AUTO_MIGRATE: 'true',
      SUBIZA_SSRF_ALLOWLIST: withLoopbackAllowlist(process.env.SUBIZA_SSRF_ALLOWLIST)
    }),
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit'
  })

  try {
    await waitForServerReady({
      url: `${e2eBaseUrl}/health/live`,
      serverProcess,
      timeoutMs: 45_000
    })
    process.exitCode = await runPlaywright(e2eBaseUrl)
  } finally {
    await stopServer(serverProcess)
  }
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
