import { parseEnv } from '@subiza/env/server'
import { Client } from 'pg'
import { loadEnvFile, mergeEnv } from '../lib/env-file'
import { captureCommand } from '../lib/process'

interface CheckResult {
  name: string
  ok: boolean
  severity: 'fail' | 'warn'
  detail: string
}

function format(result: CheckResult): string {
  const icon = result.ok ? 'ok ' : result.severity === 'fail' ? 'FAIL' : 'warn'
  return `[${icon}] ${result.name}: ${result.detail}`
}

/**
 * Validates the local deployment prerequisites. Never prints secret values —
 * only presence/absence and shape checks are reported.
 */
export async function doctorCommand(flags: Record<string, string | boolean>): Promise<number> {
  const envPath = typeof flags.env === 'string' ? flags.env : '.env'
  const merged = mergeEnv(loadEnvFile(envPath))
  const results: CheckResult[] = []

  results.push({
    name: 'bun',
    ok: typeof Bun !== 'undefined',
    severity: 'warn',
    detail: typeof Bun !== 'undefined' ? `v${Bun.version}` : 'CLI is not running under Bun'
  })

  let parsedEnv: ReturnType<typeof parseEnv>
  try {
    parsedEnv = parseEnv(merged)
    results.push({
      name: 'env',
      ok: true,
      severity: 'fail',
      detail: 'server environment variables parse successfully'
    })
  } catch (error) {
    results.push({
      name: 'env',
      ok: false,
      severity: 'fail',
      detail:
        error instanceof Error
          ? (error.message.split('\n')[0] ?? 'invalid environment')
          : String(error)
    })
    for (const result of results) console.log(format(result))
    console.log('\nDoctor: 1 critical check(s) failed.')
    return 1
  }

  // Database connectivity + extension/role probes use the application role, matching production.
  const client = new Client({ connectionString: parsedEnv.DATABASE_URL })
  try {
    await client.connect()
    await client.query('select 1')
    results.push({ name: 'database', ok: true, severity: 'fail', detail: 'connection succeeded' })
    const extensions = await client.query<{ extname: string }>(
      'select extname from pg_extension where extname in ($1, $2)',
      ['vector', 'pgcrypto']
    )
    const names = new Set(extensions.rows.map((row) => row.extname))
    results.push({
      name: 'pgvector',
      ok: names.has('vector'),
      severity: 'fail',
      detail: names.has('vector')
        ? 'extension installed'
        : 'extension missing — AI retrieval will fail'
    })
  } catch (error) {
    results.push({
      name: 'database',
      ok: false,
      severity: 'fail',
      detail: error instanceof Error ? error.message : String(error)
    })
  } finally {
    await client.end().catch(() => undefined)
  }

  for (const tool of ['pg_dump', 'pg_restore']) {
    const version = await captureCommand(tool, ['--version'])
    results.push({
      name: tool,
      ok: Boolean(version),
      severity: 'warn',
      detail: version ?? 'not found on PATH — db backup/restore unavailable'
    })
  }

  if (parsedEnv.PUBSUB_DRIVER === 'valkey') {
    const valkeyHost = (() => {
      try {
        return new URL(parsedEnv.VALKEY_URL).hostname
      } catch {
        return null
      }
    })()
    results.push({
      name: 'valkey',
      ok: Boolean(valkeyHost),
      severity: 'fail',
      detail: valkeyHost
        ? `configured for ${valkeyHost} (connectivity verified at startup)`
        : 'VALKEY_URL is not a valid URL'
    })
  }

  if (parsedEnv.STORAGE_DRIVER === 's3') {
    const missing = [
      ['S3_ENDPOINT', parsedEnv.S3_ENDPOINT],
      ['S3_BUCKET', parsedEnv.S3_BUCKET],
      ['S3_ACCESS_KEY', parsedEnv.S3_ACCESS_KEY],
      ['S3_SECRET_KEY', parsedEnv.S3_SECRET_KEY]
    ].filter(([, value]) => !value)
    results.push({
      name: 's3-storage',
      ok: missing.length === 0,
      severity: 'fail',
      detail:
        missing.length === 0
          ? 'all S3 variables present'
          : `missing ${missing.map(([key]) => key).join(', ')}`
    })
  }

  const serverUrl = typeof flags.url === 'string' ? flags.url : process.env.SUBIZA_API_URL
  if (serverUrl) {
    try {
      const response = await fetch(`${serverUrl.replace(/\/+$/, '')}/health/ready`)
      results.push({
        name: 'server-readiness',
        ok: response.ok,
        severity: 'warn',
        detail: `GET /health/ready → ${response.status}`
      })
    } catch (error) {
      results.push({
        name: 'server-readiness',
        ok: false,
        severity: 'warn',
        detail: error instanceof Error ? error.message : String(error)
      })
    }
  }

  let failures = 0
  for (const result of results) {
    if (!result.ok && result.severity === 'fail') failures += 1
    console.log(format(result))
  }
  console.log(
    failures === 0
      ? '\nDoctor: all critical checks passed.'
      : `\nDoctor: ${failures} critical check(s) failed.`
  )
  return failures === 0 ? 0 : 1
}
