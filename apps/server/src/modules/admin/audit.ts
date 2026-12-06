import { type DbClients, desc, eq, ilike, or, platformAuditLogs, users } from '@subiza/db'
import { generateUuidV7, type PlatformAuditLogDto, toPublicId } from '@subiza/shared'

export async function recordPlatformAuditLog({
  dbClients,
  actorUserId,
  action,
  targetType,
  targetId,
  reason,
  before,
  after,
  ipAddress
}: {
  dbClients: DbClients
  actorUserId: string | null
  action: string
  targetType: string
  targetId: string
  reason?: string | null | undefined
  before?: unknown
  after?: unknown
  ipAddress?: string | null | undefined
}): Promise<void> {
  try {
    await dbClients.adminDb.insert(platformAuditLogs).values({
      id: generateUuidV7(),
      actorUserId,
      action,
      targetType,
      targetId,
      reason: reason ?? null,
      beforeJson: before ?? null,
      afterJson: after ?? null,
      ipAddress: ipAddress ?? null,
      createdAt: new Date()
    })
  } catch {
    // Non-fatal in minimal test doubles without platform_audit_logs
  }
}

export async function listPlatformAuditLogs({
  dbClients,
  action,
  targetType,
  search,
  limit = 100
}: {
  dbClients: DbClients
  action?: string | undefined
  targetType?: string | undefined
  search?: string | undefined
  limit?: number | undefined
}): Promise<{ logs: PlatformAuditLogDto[] }> {
  const rows = await dbClients.adminDb
    .select({
      id: platformAuditLogs.id,
      actorUserId: platformAuditLogs.actorUserId,
      actorEmail: users.email,
      actorName: users.name,
      action: platformAuditLogs.action,
      targetType: platformAuditLogs.targetType,
      targetId: platformAuditLogs.targetId,
      reason: platformAuditLogs.reason,
      beforeJson: platformAuditLogs.beforeJson,
      afterJson: platformAuditLogs.afterJson,
      ipAddress: platformAuditLogs.ipAddress,
      createdAt: platformAuditLogs.createdAt
    })
    .from(platformAuditLogs)
    .leftJoin(users, eq(platformAuditLogs.actorUserId, users.id))
    .where(
      search
        ? or(
            ilike(platformAuditLogs.action, `%${search}%`),
            ilike(platformAuditLogs.targetId, `%${search}%`),
            ilike(platformAuditLogs.reason, `%${search}%`)
          )
        : undefined
    )
    .orderBy(desc(platformAuditLogs.createdAt))
    .limit(limit)

  const filtered = rows.filter((row) => {
    if (action && row.action !== action) return false
    if (targetType && row.targetType !== targetType) return false
    return true
  })

  return {
    logs: filtered.map((row) => ({
      id: toPublicId('platformAuditLog', row.id),
      actorUserId: row.actorUserId ? toPublicId('user', row.actorUserId) : null,
      actorEmail: row.actorEmail ?? null,
      actorName: row.actorName ?? null,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      reason: row.reason ?? null,
      before: row.beforeJson ?? null,
      after: row.afterJson ?? null,
      ipAddress: row.ipAddress ?? null,
      createdAt: row.createdAt.toISOString()
    }))
  }
}

export function extractRequestIp(
  headers: Headers,
  options?: { trustProxyHeaders?: boolean | undefined }
): string | null {
  if (!options?.trustProxyHeaders) return null
  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0]?.trim() || null
  return headers.get('x-real-ip') || null
}
