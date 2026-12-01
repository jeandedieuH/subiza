import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { AnyElysia } from 'elysia'
import type { AppLogger } from './logger'

export interface LoadEnterprisePluginsInput {
  app: AnyElysia
  licenseKey?: string | undefined
  logger: AppLogger
}

/**
 * Clean OSS <-> /ee isolation seam.
 * Core builds and runs 100% independently when `ee/` or `SUBIZA_LICENSE_KEY` is absent.
 */
export async function loadEnterprisePlugins({
  app,
  licenseKey,
  logger
}: LoadEnterprisePluginsInput): Promise<void> {
  if (!licenseKey) return

  const eeEntry = resolve(import.meta.dir, '../../../../ee/src/index.ts')
  if (!existsSync(eeEntry)) {
    logger.warn('SUBIZA_LICENSE_KEY is set, but /ee module is not present in this build')
    return
  }

  const mod = (await import(eeEntry)) as {
    registerEnterprisePlugins?: (target: AnyElysia, key: string) => Promise<void> | void
  }
  if (typeof mod.registerEnterprisePlugins === 'function') {
    await mod.registerEnterprisePlugins(app, licenseKey)
    logger.info('Enterprise (/ee) plugins registered')
  }
}
