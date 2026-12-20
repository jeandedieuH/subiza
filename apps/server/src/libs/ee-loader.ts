import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { decryptSecret, encryptSecret, type KeyRingConfig, type SubizaAuth } from '@subiza/auth'
import * as dbModule from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import * as sharedModule from '@subiza/shared'
import { type AnyElysia, Elysia } from 'elysia'
import { z } from 'zod'
import type { createAuthPlugin } from '../plugins/auth'
import {
  canAddWorkspaceMember,
  releaseOverQuotaConversations,
  resolveWorkspaceEntitlement,
  userCanAccessWorkspaceOnCurrentPlan
} from './entitlements'
import type { JobQueue } from './job-queue'
import type { AppLogger } from './logger'
import { sendSystemEmail } from './system-email'

export interface EnterpriseDeps {
  Elysia: typeof Elysia
  z: typeof z
  encryptSecret: typeof encryptSecret
  decryptSecret: typeof decryptSecret
  db: typeof dbModule
  shared: typeof sharedModule
  sendSystemEmail: typeof sendSystemEmail
  resolveWorkspaceEntitlement: typeof resolveWorkspaceEntitlement
  canAddWorkspaceMember: typeof canAddWorkspaceMember
  releaseOverQuotaConversations: typeof releaseOverQuotaConversations
  userCanAccessWorkspaceOnCurrentPlan: typeof userCanAccessWorkspaceOnCurrentPlan
}

export interface LoadEnterprisePluginsInput {
  app: AnyElysia
  dbClients?: dbModule.DbClients | undefined
  auth?: SubizaAuth | undefined
  authPlugin?: ReturnType<typeof createAuthPlugin> | undefined
  keyConfig?: KeyRingConfig | undefined
  env?: AppEnv | undefined
  jobQueue?: JobQueue | undefined
  licenseKey?: string | undefined
  logger: AppLogger
  registerWorkers?: boolean | undefined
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
  jobQueue,
  licenseKey,
  logger,
  registerWorkers = false,
  eeEntryPath
}: LoadEnterprisePluginsInput): Promise<void> {
  if (!licenseKey) return

  // The ee/ entry lives at the repo root in development (apps/server/src/libs is four
  // levels deep) but one level higher relative to the production bundle, because
  // `bun build` collapses src/libs into a single dist/index.js file. Probe both so the
  // module resolves identically in dev, test, and the shipped container image.
  const candidates = eeEntryPath
    ? [eeEntryPath]
    : [
        resolve(import.meta.dir, '../../../../ee/src/index.ts'),
        resolve(import.meta.dir, '../../../ee/src/index.ts')
      ]
  const eeEntry = candidates.find((candidate) => existsSync(candidate))
  if (!eeEntry) {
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
        jobQueue?: JobQueue | undefined
        logger: AppLogger
        registerWorkers?: boolean | undefined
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
        jobQueue,
        logger,
        registerWorkers,
        deps: {
          Elysia,
          z,
          encryptSecret,
          decryptSecret,
          db: dbModule,
          shared: sharedModule,
          sendSystemEmail,
          resolveWorkspaceEntitlement,
          canAddWorkspaceMember,
          releaseOverQuotaConversations,
          userCanAccessWorkspaceOnCurrentPlan
        }
      },
      licenseKey
    )
    logger.info('Enterprise (/ee) plugins registered')
  }
}
