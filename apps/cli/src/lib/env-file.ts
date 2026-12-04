import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Small dependency-free .env parser — CLI must never print the values it loads. */
export function loadEnvFile(path: string): Record<string, string> {
  const filePath = resolve(path)
  if (!existsSync(filePath)) return {}
  const values: Record<string, string> = {}
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIndex = trimmed.indexOf('=')
    if (eqIndex < 1) continue
    const key = trimmed.slice(0, eqIndex).trim()
    let value = trimmed.slice(eqIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    values[key] = value
  }
  return values
}

export function mergeEnv(fileValues: Record<string, string>): NodeJS.ProcessEnv {
  return { ...fileValues, ...process.env }
}
