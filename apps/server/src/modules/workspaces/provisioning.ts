import { randomBytes } from 'node:crypto'
import { encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  auditLogs,
  type DbClient,
  type DbClients,
  type DbTransaction,
  kbPortals,
  sql,
  withWorkspace,
  workspaceMembers,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  generateUuidV7,
  toPublicId,
  type WorkspaceCreationEligibility,
  type WorkspaceSummary
} from '@subiza/shared'

export function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as { code?: unknown; cause?: unknown }
  if (record.code === '23505') return true
  if (record.cause && typeof record.cause === 'object') {
    return (record.cause as { code?: unknown }).code === '23505'
  }
  return false
}

export async function isWorkspaceSlugAvailable({
  dbClients,
  slug
}: {
  dbClients: DbClients
  slug: string
}): Promise<boolean> {
  const result = await dbClients.appDb.execute<{ available: boolean }>(
    sql`SELECT subiza_is_workspace_slug_available(${slug.trim().toLowerCase()}) AS available`
  )
  return Boolean(result.rows[0]?.available)
}

export interface ProvisionWorkspaceInput {
  dbClients: DbClients
  db?: DbClient | DbTransaction | undefined
  keyConfig: KeyRingConfig
  ownerUserId: string
  name: string
  slug: string
  auditAction: 'workspace.initialized' | 'workspace.created'
  initialPlanTier?: 'oss' | 'free'
}

/**
 * Creates a workspace, seals a per-workspace HMAC secret, adds the creator as
 * `owner`, and records an audit log inside a single RLS-bound transaction.
 */
export async function provisionWorkspace({
  dbClients,
  db,
  keyConfig,
  ownerUserId,
  name,
  slug,
  auditAction,
  initialPlanTier = 'oss'
}: ProvisionWorkspaceInput): Promise<WorkspaceSummary> {
  const workspaceId = generateUuidV7()
  const normalizedSlug = slug.trim().toLowerCase()
  const rawHmacSecret = randomBytes(32).toString('hex')
  const hmacSecretEncrypted = encryptSecret({
    plaintext: rawHmacSecret,
    workspaceId,
    keyConfig
  })

  const created = await withWorkspace({ db: db ?? dbClients.appDb, workspaceId }, async (tx) => {
    const [workspace] = await tx
      .insert(workspaces)
      .values({
        id: workspaceId,
        slug: normalizedSlug,
        name,
        hmacSecretEncrypted,
        planTier: initialPlanTier
      })
      .returning()

    await tx.insert(workspaceMembers).values({
      id: generateUuidV7(),
      workspaceId,
      userId: ownerUserId,
      role: 'owner',
      presenceStatus: 'online'
    })

    // Every workspace starts with a URL-compatible default Help Center portal.
    await tx.insert(kbPortals).values({
      id: generateUuidV7(),
      workspaceId,
      slug: normalizedSlug,
      name: `${name} Help Center`,
      defaultLocale: 'en',
      supportedLocalesText: ['en']
    })

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: ownerUserId,
      action: auditAction,
      targetType: 'workspace',
      targetId: workspaceId,
      metadataJson: { slug: normalizedSlug }
    })

    return workspace
  })

  if (!created) {
    throw new Error('Failed to create workspace row')
  }

  return {
    id: toPublicId('workspace', created.id),
    slug: created.slug,
    name: created.name,
    role: 'owner',
    planTier: created.planTier,
    createdAt: created.createdAt.toISOString()
  }
}

export interface ResolveWorkspaceCreationEligibilityInput {
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'MAX_OWNED_WORKSPACES'>
  ownedCount: number
  emailVerified: boolean
}

/**
 * Encapsulates who may create a new workspace across deployment modes.
 * Kept as a pure helper so plan-tier limits can replace MAX_OWNED_WORKSPACES later.
 */
export function resolveWorkspaceCreationEligibility({
  env,
  ownedCount,
  emailVerified
}: ResolveWorkspaceCreationEligibilityInput): WorkspaceCreationEligibility {
  if (env.SUBIZA_DEPLOYMENT_MODE === 'cloud') {
    if (!emailVerified) {
      return {
        canCreate: false,
        reason: 'Verify your email address before creating a workspace.',
        ownedCount,
        limit: env.MAX_OWNED_WORKSPACES
      }
    }

    if (ownedCount >= env.MAX_OWNED_WORKSPACES) {
      return {
        canCreate: false,
        reason: `Workspace limit reached (${env.MAX_OWNED_WORKSPACES} owned workspaces per account).`,
        ownedCount,
        limit: env.MAX_OWNED_WORKSPACES
      }
    }

    return {
      canCreate: true,
      reason: null,
      ownedCount,
      limit: env.MAX_OWNED_WORKSPACES
    }
  }

  if (ownedCount < 1) {
    return {
      canCreate: false,
      reason:
        'Only existing workspace owners can create additional workspaces on self-hosted instances.',
      ownedCount,
      limit: null
    }
  }

  return {
    canCreate: true,
    reason: null,
    ownedCount,
    limit: null
  }
}
