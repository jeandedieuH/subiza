import { getEnabledSocialProviders, type KeyRingConfig, type SubizaAuth } from '@subiza/auth'
import { type DbClients, eq, platformSettings, sql, users } from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { type InstanceInfo, platformFlagsSchema, toPublicId } from '@subiza/shared'
import type { AppLogger } from '../../libs/logger'
import { runWithTrustedSignup } from '../../libs/signup-context'
import {
  isPgUniqueViolation,
  isWorkspaceSlugAvailable,
  provisionWorkspace
} from '../workspaces/provisioning'
import type { InitializeSetupBody, InitializeSetupDto, SetupStatusDto } from './model'

const SETUP_ADVISORY_LOCK_ID = 782492002

export async function getSetupStatus({
  dbClients
}: {
  dbClients: DbClients
}): Promise<SetupStatusDto> {
  const result = await dbClients.appDb.execute<{ initialized: boolean }>(
    sql`SELECT subiza_is_initialized() AS initialized`
  )
  return { initialized: Boolean(result.rows[0]?.initialized) }
}

export async function getInstanceInfo({
  dbClients,
  env
}: {
  dbClients: DbClients
  env: AppEnv
}): Promise<InstanceInfo> {
  const isCloud = env.SUBIZA_DEPLOYMENT_MODE === 'cloud'
  let setupRequired = false
  if (!isCloud) {
    const status = await getSetupStatus({ dbClients })
    setupRequired = !status.initialized
  }

  let flags = platformFlagsSchema.parse({})
  try {
    const [row] = await dbClients.adminDb
      .select({ valueJson: platformSettings.valueJson })
      .from(platformSettings)
      .where(eq(platformSettings.key, 'platform.flags'))
      .limit(1)
    if (row?.valueJson) {
      flags = platformFlagsSchema.parse(row.valueJson)
    }
  } catch {
    // Graceful fallback in fakeDb test environments
  }

  const signupEnabled = flags.signupEnabledOverride !== null ? flags.signupEnabledOverride : isCloud

  return {
    mode: env.SUBIZA_DEPLOYMENT_MODE,
    setupRequired,
    signupEnabled,
    emailVerificationRequired: isCloud,
    socialProviders: getEnabledSocialProviders(env),
    aiManaged: isCloud,
    ssoEnabled: Boolean(env.SUBIZA_LICENSE_KEY),
    maintenanceMode: flags.maintenanceMode,
    announcement: flags.announcement
  }
}

export type InitializeSetupResult =
  | { ok: true; data: InitializeSetupDto; setCookies: string[] }
  | { ok: false; statusCode: 400 | 404 | 409 | 500; error: string }

export interface InitializeSetupServiceInput {
  dbClients: DbClients
  auth: SubizaAuth
  keyConfig: KeyRingConfig
  env: AppEnv
  logger: AppLogger
  input: InitializeSetupBody
  headers: Headers
}

async function withSetupAdvisoryLock<T>(
  dbClients: DbClients,
  fn: () => Promise<T>
): Promise<{ locked: true; value: T } | { locked: false }> {
  const pool = dbClients.appPool as { connect?: typeof dbClients.appPool.connect } | undefined
  if (!pool || typeof pool.connect !== 'function') {
    // Fake DB test environments have no underlying pg Pool; fall through without locking.
    return { locked: true, value: await fn() }
  }

  const client = await pool.connect()
  let acquired = false
  try {
    const lockRes = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [SETUP_ADVISORY_LOCK_ID]
    )
    acquired = Boolean(lockRes.rows[0]?.acquired)
    if (!acquired) {
      return { locked: false }
    }
    return { locked: true, value: await fn() }
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [SETUP_ADVISORY_LOCK_ID]).catch(() => {})
    }
    client.release()
  }
}

export async function initializeSetup({
  dbClients,
  auth,
  keyConfig,
  env,
  logger,
  input,
  headers
}: InitializeSetupServiceInput): Promise<InitializeSetupResult> {
  if (env.SUBIZA_DEPLOYMENT_MODE === 'cloud') {
    return { ok: false, statusCode: 404, error: 'First-run setup is disabled in cloud mode' }
  }

  const lockResult = await withSetupAdvisoryLock(
    dbClients,
    async (): Promise<InitializeSetupResult> => {
      const status = await getSetupStatus({ dbClients })
      if (status.initialized) {
        return { ok: false, statusCode: 409, error: 'Subiza instance is already initialized' }
      }

      const slugAvailable = await isWorkspaceSlugAvailable({
        dbClients,
        slug: input.workspaceSlug
      })
      if (!slugAvailable) {
        return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
      }

      const signUpResponse = await runWithTrustedSignup(
        { reason: 'setup', email: input.ownerEmail },
        () =>
          auth.api.signUpEmail({
            body: {
              name: input.ownerName,
              email: input.ownerEmail,
              password: input.ownerPassword
            },
            headers,
            asResponse: true
          })
      )

      if (!signUpResponse.ok) {
        const errPayload = (await signUpResponse.json().catch(() => null)) as {
          message?: string
        } | null
        return {
          ok: false,
          statusCode: 400,
          error: errPayload?.message ?? 'Failed to create initial owner account'
        }
      }

      const signUpData = (await signUpResponse.json()) as {
        user: { id: string; email: string; name: string }
      }

      try {
        const workspace = await provisionWorkspace({
          dbClients,
          keyConfig,
          ownerUserId: signUpData.user.id,
          name: input.workspaceName,
          slug: input.workspaceSlug,
          auditAction: 'workspace.initialized'
        })

        return {
          ok: true,
          setCookies: signUpResponse.headers.getSetCookie(),
          data: {
            workspace: {
              id: workspace.id,
              slug: workspace.slug,
              name: workspace.name
            },
            user: {
              id: toPublicId('user', signUpData.user.id),
              email: signUpData.user.email,
              name: signUpData.user.name
            }
          }
        }
      } catch (error) {
        // Compensation: remove the newly created owner if workspace provisioning fails
        // so the instance does not get stranded with an uninitialized DB and taken email.
        await dbClients.appDb
          .delete(users)
          .where(eq(users.id, signUpData.user.id))
          .catch((cleanupErr) => {
            logger.error(
              { err: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr) },
              'Failed to clean up owner account after setup failure'
            )
          })

        if (isPgUniqueViolation(error)) {
          return { ok: false, statusCode: 409, error: 'This workspace slug is already taken' }
        }

        logger.error(
          { err: error instanceof Error ? error.message : String(error) },
          'Setup workspace provisioning failed'
        )
        return { ok: false, statusCode: 500, error: 'Failed to provision workspace' }
      }
    }
  )

  if (!lockResult.locked) {
    return { ok: false, statusCode: 409, error: 'Setup is already in progress' }
  }

  return lockResult.value
}
