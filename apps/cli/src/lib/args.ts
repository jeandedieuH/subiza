export interface ParsedArgs {
  positional: string[]
  flags: Record<string, string | boolean>
}

/** Minimal argv parser: supports `--key value`, `--key=value` and boolean flags. */
export function parseArgs(argv: string[], booleanFlags: string[] = []): ParsedArgs {
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] as string
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const eqIndex = token.indexOf('=')
    if (eqIndex > 2) {
      flags[token.slice(2, eqIndex)] = token.slice(eqIndex + 1)
      continue
    }
    const key = token.slice(2)
    if (booleanFlags.includes(key)) {
      flags[key] = true
      continue
    }
    const next = argv[index + 1]
    if (next && !next.startsWith('--')) {
      flags[key] = next
      index += 1
    } else {
      flags[key] = true
    }
  }
  return { positional, flags }
}

export function stringFlag(
  flags: Record<string, string | boolean>,
  key: string
): string | undefined {
  const value = flags[key]
  return typeof value === 'string' ? value : undefined
}

export function requireFlag(
  flags: Record<string, string | boolean>,
  key: string,
  envFallback?: string
): string {
  const value = stringFlag(flags, key) ?? envFallback
  if (!value) throw new Error(`Missing required --${key} (or environment fallback)`)
  return value
}
