import type { AnalyticsDashboardResponseDto, AnalyticsDimensionResponseDto } from '@subiza/shared'

/** RFC 4180 CSV cell escaping with formula-injection neutralization. */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  let str = String(value)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function serializeCsvRows(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')]
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','))
  }
  return `${lines.join('\r\n')}\r\n`
}

export function buildOverviewAnalyticsCsv(data: AnalyticsDashboardResponseDto): string {
  return serializeCsvRows(
    [
      'bucket_start',
      'channel',
      'conversations_opened',
      'conversations_resolved',
      'reopened_count',
      'ai_deflected',
      'human_escalated',
      'avg_first_response_ms',
      'avg_resolution_ms',
      'sla_percent',
      'ai_tokens_total',
      'ai_cost_usd',
      'csat_average',
      'csat_count'
    ],
    data.series.map((row) => [
      row.bucketStart,
      row.channel,
      row.conversationsOpened,
      row.conversationsResolved,
      row.reopenedCount ?? 0,
      row.aiDeflected,
      row.humanEscalated,
      row.avgFirstResponseMs ?? '',
      row.avgResolutionMs ?? '',
      row.slaPercent ?? '',
      row.aiTokensTotal,
      row.aiCostUsd,
      row.csatAverage ?? '',
      row.csatCount
    ])
  )
}

export function buildDimensionalAnalyticsCsv(data: AnalyticsDimensionResponseDto): string {
  return serializeCsvRows(
    [
      'dimension_type',
      'dimension_key',
      'display_name',
      'hours_mode',
      'conversations_opened',
      'conversations_resolved',
      'reopened_count',
      'avg_first_response_ms',
      'avg_resolution_ms',
      'sla_met_count',
      'sla_breach_count',
      'sla_percent',
      'ai_resolved_count',
      'ai_handed_off_count',
      'csat_average',
      'csat_count'
    ],
    data.rows.map((row) => [
      data.dimensionType,
      row.dimensionKey,
      row.displayName,
      data.hoursMode,
      row.conversationsOpened,
      row.conversationsResolved,
      row.reopenedCount,
      row.avgFirstResponseMs ?? '',
      row.avgResolutionMs ?? '',
      row.slaMetCount,
      row.slaBreachCount,
      row.slaPercent ?? '',
      row.aiResolvedCount,
      row.aiHandedOffCount,
      row.csatAverage ?? '',
      row.csatCount
    ])
  )
}
