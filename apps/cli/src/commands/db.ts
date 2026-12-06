import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnvFile, mergeEnv } from '../lib/env-file'
import { runCommand } from '../lib/process'

function sanitizedDatabaseTarget(flags: Record<string, string | boolean>): {
  connectionUrl: string
  env: NodeJS.ProcessEnv
} {
  const merged = mergeEnv(loadEnvFile(typeof flags.env === 'string' ? flags.env : '.env'))
  const url = merged.DATABASE_ADMIN_URL ?? merged.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not configured (check --env file)')

  const parsed = new URL(url)
  const password = parsed.password ? decodeURIComponent(parsed.password) : ''
  // Pass DB password through PGPASSWORD rather than CLI argv so it is not visible in `ps`.
  parsed.password = ''

  return {
    connectionUrl: parsed.toString(),
    env: {
      ...process.env,
      ...(password ? { PGPASSWORD: password } : {})
    }
  }
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
}

/** `subiza db backup [--out dir]` — custom-format pg_dump, restorable with pg_restore. */
export async function dbBackupCommand(flags: Record<string, string | boolean>): Promise<number> {
  const outDir = resolve(typeof flags.out === 'string' ? flags.out : './backups')
  mkdirSync(outDir, { recursive: true })
  const file = resolve(outDir, `subiza-backup-${timestamp()}.dump`)
  const { connectionUrl, env } = sanitizedDatabaseTarget(flags)
  const code = await runCommand({
    command: 'pg_dump',
    args: ['--format=custom', '--compress=6', '--no-owner', '--file', file, connectionUrl],
    env
  })
  if (code === 0) console.log(`Backup written to ${file}`)
  return code
}

/**
 * `subiza db restore --file backup.dump --yes` — destructive by design, so it
 * requires both the explicit file flag and the interactive-style confirmation flag.
 */
export async function dbRestoreCommand(flags: Record<string, string | boolean>): Promise<number> {
  const file = typeof flags.file === 'string' ? flags.file : undefined
  if (!file) throw new Error('Missing required --file <path-to-dump>')
  if (flags.yes !== true) {
    throw new Error('Restore overwrites database contents. Re-run with --yes to confirm.')
  }
  const { connectionUrl, env } = sanitizedDatabaseTarget(flags)
  return runCommand({
    command: 'pg_restore',
    args: ['--clean', '--if-exists', '--no-owner', '--dbname', connectionUrl, resolve(file)],
    env
  })
}
