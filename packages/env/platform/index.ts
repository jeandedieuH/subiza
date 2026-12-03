import { createEnv } from '@t3-oss/env-core'
import { z } from 'zod'
import { readProcessEnvVar, type ViteImportMetaEnv } from '../vite-env'

/**
 * Client-safe environment for apps/platform (Vite SPA).
 * Only VITE_-prefixed variables are exposed to the browser bundle.
 * Keys are read with runtimeEnvStrict because Vite only statically replaces
 * direct `import.meta.env.X` accesses in production builds.
 */
export const platformEnv = createEnv({
  clientPrefix: 'VITE_',
  client: {
    // Base URL of the Subiza API server. When unset the SPA talks to its own
    // origin (production serves app + API behind one host / dev uses the Vite proxy).
    VITE_SERVER_URL: z.url().optional()
  },
  runtimeEnvStrict: {
    VITE_SERVER_URL:
      (import.meta as unknown as ViteImportMetaEnv).env.VITE_SERVER_URL ??
      readProcessEnvVar('VITE_SERVER_URL')
  },
  emptyStringAsUndefined: true
})

export type PlatformEnv = typeof platformEnv
