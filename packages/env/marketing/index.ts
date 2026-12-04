import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'
import { readProcessEnvVar, type ViteImportMetaEnv } from '../vite-env'

const booleanFlagSchema = z.union([z.boolean(), z.string()]).transform((value) => {
  if (typeof value === 'boolean') return value
  return value.trim().toLowerCase() === 'true' || value.trim() === '1'
})

/**
 * Client-safe environment for apps/marketing (TanStack Start + Vite).
 * Only VITE_-prefixed variables are exposed to the browser bundle.
 * Empty strings are treated as unset so defaults still apply.
 * Keys are read with runtimeEnvStrict because Vite only statically replaces
 * direct `import.meta.env.X` accesses in production builds — each access below
 * must remain a literal member expression (the type assertion erases at compile
 * time), and process.env acts as a runtime fallback during SSR.
 */
export const marketingEnv = createEnv({
  clientPrefix: 'VITE_',
  client: {
    VITE_SITE_URL: z.url().default('https://example.com'),
    VITE_PLATFORM_URL: z.url().default('https://platform.example.com'),
    VITE_DOCS_URL: z.url().default('https://docs.example.com'),
    VITE_GITHUB_URL: z.url().default('https://github.com/jeandedieuH/subiza'),
    VITE_WIDGET_WORKSPACE_ID: z.string().min(1).optional(),
    VITE_WIDGET_HOST: z.url().default('https://platform.example.com'),
    VITE_CONTACT_WEBHOOK_URL: z.url().optional(),
    VITE_SIGNUP_ENABLED: booleanFlagSchema.default(true)
  },
  runtimeEnvStrict: {
    VITE_SITE_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_SITE_URL ??
      readProcessEnvVar('VITE_SITE_URL'),
    VITE_PLATFORM_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_PLATFORM_URL ??
      readProcessEnvVar('VITE_PLATFORM_URL'),
    VITE_DOCS_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_DOCS_URL ??
      readProcessEnvVar('VITE_DOCS_URL'),
    VITE_GITHUB_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_GITHUB_URL ??
      readProcessEnvVar('VITE_GITHUB_URL'),
    VITE_WIDGET_WORKSPACE_ID:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_WIDGET_WORKSPACE_ID ??
      readProcessEnvVar('VITE_WIDGET_WORKSPACE_ID'),
    VITE_WIDGET_HOST:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_WIDGET_HOST ??
      readProcessEnvVar('VITE_WIDGET_HOST'),
    VITE_CONTACT_WEBHOOK_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_CONTACT_WEBHOOK_URL ??
      readProcessEnvVar('VITE_CONTACT_WEBHOOK_URL'),
    VITE_SIGNUP_ENABLED:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_SIGNUP_ENABLED ??
      readProcessEnvVar('VITE_SIGNUP_ENABLED')
  },
  emptyStringAsUndefined: true
})

export type MarketingEnv = typeof marketingEnv
