#!/usr/bin/env bun
import { dbBackupCommand, dbRestoreCommand } from './commands/db'
import { devCommand } from './commands/dev'
import { docsPushCommand } from './commands/docs'
import { doctorCommand } from './commands/doctor'
import { importCommand } from './commands/import'
import { workflowsSyncCommand } from './commands/workflows'
import { parseArgs } from './lib/args'

const BOOLEAN_FLAGS = ['yes', 'wait', 'dry-run', 'prune', 'help']

const USAGE = `subiza — Subiza platform CLI

Usage:
  subiza dev                                    Start the full local dev environment
  subiza doctor [--env .env] [--url https://…]  Validate deployment prerequisites
  subiza db backup [--out ./backups]            pg_dump the database (custom format)
  subiza db restore --file <dump> --yes         Restore a database backup (destructive)
  subiza docs push [dir] [--dry-run]            Sync markdown docs into the Help Center
  subiza workflows sync [dir] [--prune]         Sync workflow YAML definitions
  subiza import <intercom|chatwoot>             Migrate from Intercom/Chatwoot
      --file export.json                        Import a JSON export, or
      --api-token <token> [--account-id <id>]   Import directly from the provider API
      [--wait]                                  Block until the import completes

API flags (or env): --url/SUBIZA_API_URL, --workspace/SUBIZA_WORKSPACE_ID, --key/SUBIZA_API_KEY
`

export async function main(argv: string[]): Promise<number> {
  const { positional, flags } = parseArgs(argv, BOOLEAN_FLAGS)
  const [command, subcommand, ...rest] = positional

  if (!command || flags.help === true) {
    console.log(USAGE)
    return command ? 1 : 0
  }

  if (command === 'dev') return devCommand()
  if (command === 'doctor') return doctorCommand(flags)
  if (command === 'db' && subcommand === 'backup') return dbBackupCommand(flags)
  if (command === 'db' && subcommand === 'restore') return dbRestoreCommand(flags)
  if (command === 'docs' && subcommand === 'push') return docsPushCommand(rest, flags)
  if (command === 'workflows' && subcommand === 'sync') return workflowsSyncCommand(rest, flags)
  if (command === 'import') return importCommand(subcommand ? [subcommand, ...rest] : rest, flags)

  console.error(`Unknown command: ${positional.join(' ')}\n`)
  console.log(USAGE)
  return 1
}

// Only run when executed as the CLI entrypoint, not when imported by tests.
if (import.meta.main) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((error: unknown) => {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    })
}
