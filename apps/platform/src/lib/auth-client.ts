import { platformEnv } from '@subiza/env/platform'
import { magicLinkClient, twoFactorClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

const baseURL =
  platformEnv.VITE_SERVER_URL ??
  (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001')

export const authClient = createAuthClient({
  baseURL,
  basePath: '/api/auth',
  plugins: [twoFactorClient(), magicLinkClient()]
})
