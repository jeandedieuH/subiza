import type {
  AnalyticsAiHandoffResponseDto,
  AnalyticsCsatResponseDto,
  AnalyticsDashboardResponseDto,
  AnalyticsDimensionResponseDto,
  AnalyticsDimensionType,
  AnalyticsLiveViewResponseDto,
  AnalyticsSlaBreachResponseDto
} from '@subiza/shared'
import { buildApiUrl } from '@/lib/api'

export type HoursMode = 'calendar' | 'business'
export type AnalyticsGranularity = 'hour' | 'day'

export async function fetchAnalyticsDashboard({
  workspaceId,
  granularity,
  hoursMode
}: {
  workspaceId: string
  granularity: AnalyticsGranularity
  hoursMode: HoursMode
}): Promise<AnalyticsDashboardResponseDto> {
  const params = new URLSearchParams({ granularity, hoursMode })
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/dashboard?${params}`),
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`Analytics request failed (${response.status})`)
  return (await response.json()) as AnalyticsDashboardResponseDto
}

export async function fetchAnalyticsDimensions({
  workspaceId,
  dimensionType,
  granularity,
  hoursMode
}: {
  workspaceId: string
  dimensionType: AnalyticsDimensionType
  granularity: AnalyticsGranularity
  hoursMode: HoursMode
}): Promise<AnalyticsDimensionResponseDto> {
  const params = new URLSearchParams({ dimensionType, granularity, hoursMode })
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/dimensions?${params}`),
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`Dimension report failed (${response.status})`)
  return (await response.json()) as AnalyticsDimensionResponseDto
}

export async function fetchLiveAnalytics(
  workspaceId: string
): Promise<AnalyticsLiveViewResponseDto> {
  const response = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/live`), {
    credentials: 'include'
  })
  if (!response.ok) throw new Error(`Live analytics failed (${response.status})`)
  return (await response.json()) as AnalyticsLiveViewResponseDto
}

export async function fetchSlaBreaches(
  workspaceId: string,
  priority?: string
): Promise<AnalyticsSlaBreachResponseDto> {
  const params = new URLSearchParams()
  if (priority) params.set('priority', priority)
  const qs = params.toString()
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/sla-breaches${qs ? `?${qs}` : ''}`),
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`SLA breaches report failed (${response.status})`)
  return (await response.json()) as AnalyticsSlaBreachResponseDto
}

export async function fetchCsatResponses(
  workspaceId: string,
  score?: number
): Promise<AnalyticsCsatResponseDto> {
  const params = new URLSearchParams()
  if (score !== undefined) params.set('score', String(score))
  const qs = params.toString()
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/csat-responses${qs ? `?${qs}` : ''}`),
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`CSAT report failed (${response.status})`)
  return (await response.json()) as AnalyticsCsatResponseDto
}

export async function fetchAiHandoffs(workspaceId: string): Promise<AnalyticsAiHandoffResponseDto> {
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/ai-handoffs`),
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`AI handoff report failed (${response.status})`)
  return (await response.json()) as AnalyticsAiHandoffResponseDto
}

export function getAnalyticsExportCsvUrl({
  workspaceId,
  report,
  granularity,
  hoursMode
}: {
  workspaceId: string
  report: 'overview' | AnalyticsDimensionType
  granularity: AnalyticsGranularity
  hoursMode: HoursMode
}): string {
  const params = new URLSearchParams({ report, granularity, hoursMode })
  return buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/export.csv?${params}`)
}

export function formatAnalyticsDuration(value: number | null): string {
  if (value === null) return '—'
  if (value < 60_000) return `${Math.round(value / 1000)}s`
  if (value < 3_600_000) return `${Math.round(value / 60_000)}m`
  return `${(value / 3_600_000).toFixed(1)}h`
}
