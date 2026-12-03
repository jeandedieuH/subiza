/**
 * Typed view over `import.meta` for reading Vite env vars without depending on
 * vite/client types (vite is not hoisted in this monorepo).
 *
 * IMPORTANT: every read must stay a direct `import.meta.env.X` member expression
 * in the emitted JS — type assertions erase fully, but aliasing or optional
 * chaining would break Vite's static replacement in production builds.
 */
export type ViteImportMetaEnv = { env: Record<string, string | undefined> }

/** Runtime fallback for SSR contexts (e.g. TanStack Start server rendering),
 * where the server bundle can still be configured through real process env. */
export function readProcessEnvVar(key: string): string | undefined {
  if (typeof process === 'undefined' || !process.env) return undefined
  return process.env[key]
}
