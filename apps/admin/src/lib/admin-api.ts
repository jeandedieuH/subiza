import { adminEnv } from '@subiza/env/admin'
import type {
  AdminAiEconomicsDto,
  AdminAnalyticsOverviewDto,
  AdminGatewayCreditsDto,
  AdminOverviewDto,
  AdminSystemHealthDto,
  AdminUpdateUserInput,
  AdminUpdateWorkspaceInput,
  AdminUserSummaryDto,
  AdminWorkspaceDetailDto,
  AdminWorkspaceSummaryDto,
  AiKillSwitchState,
  AiPlaygroundInput,
  AiPlaygroundResult,
  AiProvider,
  ImpersonationSessionDto,
  PlatformAiModelDto,
  PlatformAiProviderDto,
  PlatformAiRoutingProfileDto,
  PlatformAuditLogDto,
  PlatformFlagsState,
  PlatformRole,
  UpdatePlatformAiModelInput,
  UpsertPlatformAiModelInput,
  UpsertPlatformAiProviderInput,
  UpsertPlatformAiRoutingProfileInput
} from '@subiza/shared'

const API_BASE = adminEnv.VITE_SERVER_URL?.replace(/\/+$/, '') ?? ''

export class AdminApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}/api/v1/admin${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {})
    }
  })

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null
    throw new AdminApiError(
      payload?.error ?? `Admin API error (${response.status})`,
      response.status
    )
  }

  return (await response.json()) as T
}

export interface AdminMeDto {
  user: {
    id: string
    name: string
    email: string
    platformRole: PlatformRole
    twoFactorEnabled: boolean
  }
  deploymentMode: 'self-hosted' | 'cloud'
}

export function fetchAdminMe(): Promise<AdminMeDto> {
  return requestJson('/me')
}

export function fetchAdminOverview(): Promise<AdminOverviewDto> {
  return requestJson('/overview')
}

export function fetchAdminProviders(): Promise<{ providers: PlatformAiProviderDto[] }> {
  return requestJson('/ai/providers')
}

export function saveAdminProvider({
  provider,
  data
}: {
  provider: AiProvider
  data: UpsertPlatformAiProviderInput
}): Promise<{ provider: PlatformAiProviderDto }> {
  return requestJson(`/ai/providers/${provider}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  })
}

export function testAdminProvider(
  provider: AiProvider
): Promise<{ ok: boolean; latencyMs: number; error: string | null }> {
  return requestJson(`/ai/providers/${provider}/test`, { method: 'POST' })
}

export function fetchGatewayCredits(): Promise<AdminGatewayCreditsDto> {
  return requestJson('/ai/gateway/credits')
}

export function syncGatewayModels(): Promise<{
  synced: number
  created: number
  updated: number
}> {
  return requestJson('/ai/gateway/sync-models', { method: 'POST' })
}

export function fetchAdminModels(): Promise<{ models: PlatformAiModelDto[] }> {
  return requestJson('/ai/models')
}

export function createAdminModel(
  data: UpsertPlatformAiModelInput
): Promise<{ model: PlatformAiModelDto }> {
  return requestJson('/ai/models', {
    method: 'POST',
    body: JSON.stringify(data)
  })
}

export function updateAdminModel({
  modelId,
  data
}: {
  modelId: string
  data: UpdatePlatformAiModelInput
}): Promise<{ model: PlatformAiModelDto }> {
  return requestJson(`/ai/models/${encodeURIComponent(modelId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  })
}

export function deleteAdminModel(modelId: string): Promise<{ ok: boolean }> {
  return requestJson(`/ai/models/${encodeURIComponent(modelId)}`, {
    method: 'DELETE'
  })
}

export function fetchRoutingProfiles(): Promise<{ profiles: PlatformAiRoutingProfileDto[] }> {
  return requestJson('/ai/routing')
}

export function saveRoutingProfile({
  scope,
  scopeKey,
  data
}: {
  scope: 'global' | 'plan_tier' | 'workspace'
  scopeKey: string
  data: UpsertPlatformAiRoutingProfileInput
}): Promise<{ profile: PlatformAiRoutingProfileDto }> {
  return requestJson(`/ai/routing/${scope}/${encodeURIComponent(scopeKey)}`, {
    method: 'PUT',
    body: JSON.stringify(data)
  })
}

export function runAdminPlayground(data: AiPlaygroundInput): Promise<AiPlaygroundResult> {
  return requestJson('/ai/playground', {
    method: 'POST',
    body: JSON.stringify(data)
  })
}

export function saveKillSwitch(
  data: AiKillSwitchState
): Promise<{ killSwitch: AiKillSwitchState }> {
  return requestJson('/ai/kill-switch', {
    method: 'POST',
    body: JSON.stringify(data)
  })
}

export function triggerFleetReindex(reason?: string): Promise<{ queuedWorkspaces: number }> {
  return requestJson('/ai/reindex-all', {
    method: 'POST',
    body: JSON.stringify({ ...(reason ? { reason } : {}) })
  })
}

export function fetchAdminWorkspaces(params?: {
  search?: string | undefined
  planTier?: string | undefined
  status?: 'all' | 'active' | 'suspended' | undefined
  limit?: number | undefined
}): Promise<{ workspaces: AdminWorkspaceSummaryDto[] }> {
  const sp = new URLSearchParams()
  if (params?.search) sp.set('search', params.search)
  if (params?.planTier && params.planTier !== 'all') sp.set('planTier', params.planTier)
  if (params?.status && params.status !== 'all') sp.set('status', params.status)
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return requestJson(`/workspaces${qs ? `?${qs}` : ''}`)
}

export function fetchAdminWorkspaceDetail(
  workspaceId: string
): Promise<{ workspace: AdminWorkspaceDetailDto }> {
  return requestJson(`/workspaces/${encodeURIComponent(workspaceId)}`)
}

export function updateAdminWorkspace({
  workspaceId,
  data
}: {
  workspaceId: string
  data: AdminUpdateWorkspaceInput
}): Promise<{ workspace: AdminWorkspaceDetailDto }> {
  return requestJson(`/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  })
}

export function triggerWorkspaceRollup(workspaceId: string): Promise<{ ok: boolean }> {
  return requestJson(`/workspaces/${encodeURIComponent(workspaceId)}/rollup`, {
    method: 'POST'
  })
}

export function triggerWorkspaceReindex(
  workspaceId: string
): Promise<{ queuedWorkspaces: number }> {
  return requestJson(`/workspaces/${encodeURIComponent(workspaceId)}/reindex`, {
    method: 'POST'
  })
}

export function startWorkspaceImpersonation({
  workspaceId,
  reason,
  readOnly = true
}: {
  workspaceId: string
  reason: string
  readOnly?: boolean
}): Promise<{ session: ImpersonationSessionDto }> {
  return requestJson(`/workspaces/${encodeURIComponent(workspaceId)}/impersonate`, {
    method: 'POST',
    body: JSON.stringify({ reason, readOnly })
  })
}

export function revokeImpersonation(sessionId: string): Promise<{ ok: boolean }> {
  return requestJson(`/impersonation/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE'
  })
}

export function fetchAdminUsers(params?: {
  search?: string | undefined
  platformRole?: string | undefined
  limit?: number | undefined
}): Promise<{ users: AdminUserSummaryDto[] }> {
  const sp = new URLSearchParams()
  if (params?.search) sp.set('search', params.search)
  if (params?.platformRole && params.platformRole !== 'all') {
    sp.set('platformRole', params.platformRole)
  }
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return requestJson(`/users${qs ? `?${qs}` : ''}`)
}

export function updateAdminUser({
  userId,
  data
}: {
  userId: string
  data: AdminUpdateUserInput
}): Promise<{ user: AdminUserSummaryDto }> {
  return requestJson(`/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data)
  })
}

export function revokeUserSessions(userId: string): Promise<{ ok: boolean }> {
  return requestJson(`/users/${encodeURIComponent(userId)}/revoke-sessions`, {
    method: 'POST'
  })
}

export function fetchAdminAnalytics(params: {
  granularity: 'hour' | 'day'
  days: number
  planTier?: string | undefined
}): Promise<AdminAnalyticsOverviewDto> {
  const sp = new URLSearchParams({
    granularity: params.granularity,
    days: String(params.days)
  })
  if (params.planTier && params.planTier !== 'all') sp.set('planTier', params.planTier)
  return requestJson(`/analytics/overview?${sp.toString()}`)
}

export function fetchAdminAiEconomics(days: number): Promise<AdminAiEconomicsDto> {
  return requestJson(`/analytics/ai-economics?days=${days}`)
}

export function fetchAdminSystemHealth(): Promise<AdminSystemHealthDto> {
  return requestJson('/system/health')
}

export function retryAdminJob(jobId: string): Promise<{ ok: boolean }> {
  return requestJson(`/system/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST'
  })
}

export function cancelAdminJob(jobId: string): Promise<{ ok: boolean }> {
  return requestJson(`/system/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST'
  })
}

export function fetchAdminSettings(): Promise<{
  flags: PlatformFlagsState
  killSwitch: AiKillSwitchState
}> {
  return requestJson('/settings')
}

export function saveAdminSettings(
  data: PlatformFlagsState & { reason?: string | undefined }
): Promise<{ flags: PlatformFlagsState }> {
  return requestJson('/settings', {
    method: 'PUT',
    body: JSON.stringify(data)
  })
}

export function fetchAdminAuditLogs(params?: {
  action?: string | undefined
  targetType?: string | undefined
  search?: string | undefined
  limit?: number | undefined
}): Promise<{ logs: PlatformAuditLogDto[] }> {
  const sp = new URLSearchParams()
  if (params?.action) sp.set('action', params.action)
  if (params?.targetType && params.targetType !== 'all') sp.set('targetType', params.targetType)
  if (params?.search) sp.set('search', params.search)
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return requestJson(`/audit-logs${qs ? `?${qs}` : ''}`)
}
