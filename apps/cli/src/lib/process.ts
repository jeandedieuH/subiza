import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Walks upward from cwd until a Turborepo root is found. */
export function findRepoRoot(startDir = process.cwd()): string {
  let current = startDir
  for (;;) {
    if (existsSync(join(current, 'turbo.json')) && existsSync(join(current, 'package.json'))) {
      return current
    }
    const parent = dirname(current)
    if (parent === current) throw new Error('Could not locate the Subiza repo root (turbo.json)')
    current = parent
  }
}

export function runCommand({
  command,
  args,
  cwd,
  env
}: {
  command: string
  args: string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
}): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd,
      env: env ?? process.env,
      stdio: 'inherit',
      shell: process.platform === 'win32'
    })
    child.on('error', rejectPromise)
    child.on('close', (code) => resolvePromise(code ?? 1))
  })
}

/** Captures stdout instead of inheriting it — used for version probes in `doctor`. */
export function captureCommand(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: process.platform === 'win32'
    })
    let output = ''
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.on('error', () => resolvePromise(null))
    child.on('close', (code) => resolvePromise(code === 0 ? output.trim() : null))
  })
}
