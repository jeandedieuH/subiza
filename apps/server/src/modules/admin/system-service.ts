import {
  channelConnections,
  type DbClients,
  eq,
  kbSources,
  platformSettings,
  sql,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AdminSystemHealthDto,
  type AiKillSwitchState,
  hasMinimumPlatformRole,
  type PlatformFlagsState,
  type PlatformRole,
  platformFlagsSchema,
  toPublicId
} from '@subiza/shared'
import type { RealtimePubSub } from '../../libs/pubsub'
import { recordPlatformAuditLog } from './audit'

const PROCESS_STARTED_AT = Date.now()

export async function getAdminSystemHealth({
  dbClients,
  env,
  platformRole = 'platform_admin'
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'PUBSUB_DRIVER' | 'STORAGE_DRIVER' | 'MAIL_DRIVER'>
  platformRole?: PlatformRole | undefined
}): Promise<AdminSystemHealthDto> {
  const dbStart = Date.now()
  let dbOk = false
  try {
    await dbClients.adminDb.execute(sql`SELECT 1`)
    dbOk = true
  } catch {
    dbOk = false
  }
  const latencyMs = Date.now() - dbStart

  let queues: AdminSystemHealthDto['queues'] = []
  let failedJobs: AdminSystemHealthDto['failedJobs'] = []

  try {
    const queueRes = await dbClients.adminDb.execute<{
      name: string
      created: number
      active: number
      failed: number
      completed: number
    }>(sql`
      SELECT
        name,
        COUNT(*) FILTER (WHERE state = 'created')::int AS created,
        COUNT(*) FILTER (WHERE state = 'active')::int AS active,
        COUNT(*) FILTER (WHERE state = 'failed')::int AS failed,
        COUNT(*) FILTER (WHERE state = 'completed')::int AS completed
      FROM pgboss.job
      GROUP BY name
      ORDER BY name ASC
    `)
    queues = queueRes.rows.map((r) => ({
      name: String(r.name),
      created: Number(r.created ?? 0),
      active: Number(r.active ?? 0),
      failed: Number(r.failed ?? 0),
      completed: Number(r.completed ?? 0)
    }))

    const failedRes = await dbClients.adminDb.execute<{
      id: string
      name: string
      data: unknown
      output: unknown
      retry_count: number
      created_on: Date
    }>(sql`
      SELECT id, name, data, output, retry_count, created_on
      FROM pgboss.job
      WHERE state = 'failed'
      ORDER BY created_on DESC
      LIMIT 30
    `)
    const includePayloads = hasMinimumPlatformRole({
      role: platformRole,
      required: 'platform_admin'
    })
    failedJobs = failedRes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      data: includePayloads ? (r.data ?? null) : null,
      output: includePayloads ? (r.output ?? null) : null,
      retryCount: Number(r.retry_count ?? 0),
      createdOn: r.created_on instanceof Date ? r.created_on.toISOString() : String(r.created_on)
    }))
  } catch {
    // pgboss schema might not exist in unit tests or before worker boot
  }

  const [erroredChannels, erroredSources] = await Promise.all([
    dbClients.adminDb
      .select({
        id: channelConnections.id,
        workspaceId: channelConnections.workspaceId,
        workspaceName: workspaces.name,
        provider: channelConnections.provider,
        name: channelConnections.name,
        metadataJson: channelConnections.metadataJson
      })
      .from(channelConnections)
      .innerJoin(workspaces, eq(channelConnections.workspaceId, workspaces.id))
      .where(eq(channelConnections.status, 'error'))
      .limit(20),
    dbClients.adminDb
      .select({
        id: kbSources.id,
        workspaceId: kbSources.workspaceId,
        workspaceName: workspaces.name,
        type: kbSources.type,
        name: kbSources.name,
        lastError: kbSources.lastError
      })
      .from(kbSources)
      .innerJoin(workspaces, eq(kbSources.workspaceId, workspaces.id))
      .where(eq(kbSources.syncStatus, 'error'))
      .limit(20)
  ])

  return {
    database: { ok: dbOk, latencyMs },
    runtime: {
      deploymentMode: env.SUBIZA_DEPLOYMENT_MODE,
      pubsubDriver: env.PUBSUB_DRIVER,
      storageDriver: env.STORAGE_DRIVER,
      mailDriver: env.SUBIZA_DEPLOYMENT_MODE === 'cloud' ? 'emailit' : env.MAIL_DRIVER,
      uptimeSeconds: Math.floor((Date.now() - PROCESS_STARTED_AT) / 1000)
    },
    queues,
    failedJobs,
    failingSyncs: {
      channels: erroredChannels.map((c) => ({
        id: toPublicId('channelConnection', c.id),
        workspaceId: toPublicId('workspace', c.workspaceId),
        workspaceName: c.workspaceName,
        provider: c.provider,
        name: c.name,
        lastError: c.metadataJson.lastError ?? null
      })),
      kbSources: erroredSources.map((s) => ({
        id: toPublicId('kbSource', s.id),
        workspaceId: toPublicId('workspace', s.workspaceId),
        workspaceName: s.workspaceName,
        type: s.type,
        name: s.name,
        lastError: s.lastError ?? null
      }))
    }
  }
}

export async function retryPgBossJob({
  dbClients,
  jobId,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  jobId: string
  actorUserId: string
  ipAddress: string | null
}): Promise<{ ok: boolean }> {
  await dbClients.adminDb.execute(sql`
    UPDATE pgboss.job
    SET state = 'retry', retry_count = 0, start_after = now()
    WHERE id = ${jobId}::uuid AND state = 'failed'
  `)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.job.retried',
    targetType: 'pgboss_job',
    targetId: jobId,
    ipAddress
  })
  return { ok: true }
}

export async function cancelPgBossJob({
  dbClients,
  jobId,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  jobId: string
  actorUserId: string
  ipAddress: string | null
}): Promise<{ ok: boolean }> {
  await dbClients.adminDb.execute(sql`
    UPDATE pgboss.job
    SET state = 'cancelled', completed_on = now()
    WHERE id = ${jobId}::uuid AND state IN ('failed', 'created', 'retry')
  `)
  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.job.cancelled',
    targetType: 'pgboss_job',
    targetId: jobId,
    ipAddress
  })
  return { ok: true }
}

export async function getAdminPlatformSettings({
  dbClients
}: {
  dbClients: DbClients
}): Promise<{ flags: PlatformFlagsState; killSwitch: AiKillSwitchState }> {
  const rows = await dbClients.adminDb.select().from(platformSettings)
  const map = new Map(rows.map((r) => [r.key, r.valueJson]))
  const flags = platformFlagsSchema.parse(map.get('platform.flags') ?? {})
  const ksRaw = (map.get('ai.kill_switch') ?? {}) as Partial<AiKillSwitchState>
  const killSwitch: AiKillSwitchState = {
    mode: ksRaw.mode === 'paused' || ksRaw.mode === 'copilot_only' ? ksRaw.mode : 'active',
    reason: typeof ksRaw.reason === 'string' ? ksRaw.reason : '',
    ...(typeof ksRaw.updatedAt === 'string' ? { updatedAt: ksRaw.updatedAt } : {})
  }
  return { flags, killSwitch }
}

export async function updateAdminPlatformSettings({
  dbClients,
  pubsub,
  input,
  reason,
  actorUserId,
  ipAddress
}: {
  dbClients: DbClients
  pubsub?: RealtimePubSub | null | undefined
  input: PlatformFlagsState
  reason?: string | undefined
  actorUserId: string
  ipAddress: string | null
}): Promise<{ flags: PlatformFlagsState }> {
  const [existing] = await dbClients.adminDb
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'platform.flags'))
    .limit(1)

  const validated = platformFlagsSchema.parse(input)
  await dbClients.adminDb
    .insert(platformSettings)
    .values({
      key: 'platform.flags',
      valueJson: validated as unknown as Record<string, unknown>,
      updatedByUserId: actorUserId,
      updatedAt: new Date()
    })
    .onConflictDoUpdate({
      target: [platformSettings.key],
      set: {
        valueJson: validated as unknown as Record<string, unknown>,
        updatedByUserId: actorUserId,
        updatedAt: new Date()
      }
    })

  if (pubsub) {
    await pubsub
      .publish({
        kind: 'platform.settings.updated',
        key: 'platform.flags',
        updatedAt: new Date().toISOString()
      })
      .catch(() => {})
  }

  await recordPlatformAuditLog({
    dbClients,
    actorUserId,
    action: 'platform.settings.updated',
    targetType: 'platform_setting',
    targetId: 'platform.flags',
    reason: reason ?? null,
    before: existing?.valueJson ?? null,
    after: validated,
    ipAddress
  })

  return { flags: validated }
}
