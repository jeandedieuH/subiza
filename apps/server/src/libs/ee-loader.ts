import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { encryptSecret, type KeyRingConfig, type SubizaAuth } from '@subiza/auth'
import * as dbModule from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import * as sharedModule from '@subiza/shared'
import { type AnyElysia, Elysia } from 'elysia'
import { z } from 'zod'
import type { createAuthPlugin } from '../plugins/auth'
import type { AppLogger } from './logger'

export interface EnterpriseDeps {
  Elysia: typeof Elysia
  z: typeof z
  encryptSecret: typeof encryptSecret
  db: typeof dbModule
  shared: typeof sharedModule
}

export interface LoadEnterprisePluginsInput {
  app: AnyElysia
  dbClients?: dbModule.DbClients | undefined
  auth?: SubizaAuth | undefined
  authPlugin?: ReturnType<typeof createAuthPlugin> | undefined
  keyConfig?: KeyRingConfig | undefined
  env?: AppEnv | undefined
  licenseKey?: string | undefined
  logger: AppLogger
  eeEntryPath?: string | undefined
}

/**
 * Clean OSS <-> /ee isolation seam.
 * Core builds and runs 100% independently when `ee/` or `SUBIZA_LICENSE_KEY` is absent.
 * Runtime dependencies are passed via `deps` so `/ee` needs no workspace entry or node_modules.
 */
export async function loadEnterprisePlugins({
  app,
  dbClients,
  auth,
  authPlugin,
  keyConfig,
  env,
  licenseKey,
  logger,
  eeEntryPath
}: LoadEnterprisePluginsInput): Promise<void> {
  if (!licenseKey) return

  const eeEntry = eeEntryPath ?? resolve(import.meta.dir, '../../../../ee/src/index.ts')
  if (!existsSync(eeEntry)) {
    logger.warn('SUBIZA_LICENSE_KEY is set, but /ee module is not present in this build')
    return
  }

  const mod = (await import(eeEntry)) as {
    registerEnterprisePlugins?: (
      input: {
        app: AnyElysia
        dbClients?: dbModule.DbClients | undefined
        auth?: SubizaAuth | undefined
        authPlugin?: ReturnType<typeof createAuthPlugin> | undefined
        keyConfig?: KeyRingConfig | undefined
        env?: AppEnv | undefined
        logger: AppLogger
        deps: EnterpriseDeps
      },
      key: string
    ) => Promise<void> | void
  }
  if (typeof mod.registerEnterprisePlugins === 'function') {
    await mod.registerEnterprisePlugins(
      {
        app,
        dbClients,
        auth,
        authPlugin,
        keyConfig,
        env,
        logger,
        deps: {
          Elysia,
          z,
          encryptSecret,
          db: dbModule,
          shared: sharedModule
        }
      },
      licenseKey
    )
    logger.info('Enterprise (/ee) plugins registered')
  }
}
