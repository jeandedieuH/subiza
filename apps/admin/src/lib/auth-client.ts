import { adminEnv } from '@subiza/env/admin'
import { twoFactorClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'

const baseURL = adminEnv.VITE_SERVER_URL?.replace(/\/+$/, '') || window.location.origin

export const authClient = createAuthClient({
  baseURL,
  basePath: '/api/auth',
  fetchOptions: {
    credentials: 'include'
  },
  plugins: [twoFactorClient()]
})
