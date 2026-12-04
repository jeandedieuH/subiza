import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'
import { readProcessEnvVar, type ViteImportMetaEnv } from '../vite-env'

/**
 * Client-safe environment for apps/admin (Vite SPA).
 * Only VITE_-prefixed variables are exposed to the browser bundle.
 */
export const adminEnv = createEnv({
  clientPrefix: 'VITE_',
  client: {
    VITE_SERVER_URL: z.url().optional(),
    VITE_PLATFORM_URL: z.url().optional()
  },
  runtimeEnvStrict: {
    VITE_SERVER_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_SERVER_URL ??
      readProcessEnvVar('VITE_SERVER_URL'),
    VITE_PLATFORM_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_PLATFORM_URL ??
      readProcessEnvVar('VITE_PLATFORM_URL')
  },
  emptyStringAsUndefined: true
})

export type AdminEnv = typeof adminEnv
