import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cors } from '@elysia/cors'
import { staticPlugin } from '@elysia/static'
import type { SubizaAuth } from '@subiza/auth'
import type { DbClients } from '@subiza/db'
import type { AppEnv } from '@subiza/shared'
import { Elysia, NotFound, ValidationError } from 'elysia'
import { loadEnterprisePlugins } from './libs/ee-loader'
import type { AppLogger } from './libs/logger'
import { createHealthModule } from './modules/health'
import { createSetupModule } from './modules/setup'
import { createWorkspacesModule } from './modules/workspaces'
import { createAuthPlugin } from './plugins/auth'

export interface CreateAppInput {
  env: AppEnv
  dbClients: DbClients
  auth: SubizaAuth
  logger: AppLogger
}

export async function createApp({ env, dbClients, auth, logger }: CreateAppInput) {
  const authPlugin = createAuthPlugin({ auth })
  const keyConfig = {
    currentKeyHex: env.SUBIZA_ENCRYPTION_KEY,
    previousKeysRaw: env.SUBIZA_ENCRYPTION_KEYS_PREVIOUS
  }

  // Pre-built Vite Agent Inbox SPA location when running in single-container production mode
  const webDistDir = resolve(import.meta.dir, '../../web/dist')
  const indexHtmlPath = resolve(webDistDir, 'index.html')
  const hasWebDist = existsSync(indexHtmlPath)

  const app = new Elysia({ name: 'subiza-app' })
    .use(
      cors({
        origin: [env.APP_URL, env.WEB_URL],
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id']
      })
    )
    .onError(ValidationError, ({ error, status }) =>
      status(422, {
        error: 'Validation failed',
        details: error.message
      })
    )
    .onError(NotFound, ({ request, status }) => {
      const pathname = new URL(request.url).pathname
      if (
        hasWebDist &&
        request.method === 'GET' &&
        !pathname.startsWith('/api/') &&
        !pathname.startsWith('/health/')
      ) {
        return Bun.file(indexHtmlPath)
      }
      return status(404, { error: 'Not found' })
    })
    .onError(({ error, request, status }) => {
      logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
          method: request.method,
          path: new URL(request.url).pathname
        },
        'Unhandled request error'
      )

      return status(500, { error: 'Internal server error' })
    })
    .mount(auth.handler)
    .use(createHealthModule({ dbClients }))
    .use(createSetupModule({ dbClients, auth, keyConfig }))
    .use(createWorkspacesModule({ dbClients, authPlugin }))

  await loadEnterprisePlugins({
    app,
    licenseKey: env.SUBIZA_LICENSE_KEY,
    logger
  })

  if (hasWebDist) {
    app.use(
      staticPlugin({
        assets: webDistDir,
        prefix: '/'
      })
    )
  }

  return app
}

export type App = Awaited<ReturnType<typeof createApp>>
