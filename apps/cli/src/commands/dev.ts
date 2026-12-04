import { findRepoRoot, runCommand } from '../lib/process'

/** Passthrough to the Turborepo dev pipeline so `subiza dev` is the single entrypoint. */
export async function devCommand(): Promise<number> {
  const repoRoot = findRepoRoot()
  console.log(`Starting Subiza dev environment (${repoRoot})`)
  return runCommand({ command: 'bun', args: ['run', 'dev'], cwd: repoRoot })
}
