import { Trans, useLingui } from '@lingui/react/macro'
import type { AnalyticsDimensionType } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { BarChart3 } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import {
  type AnalyticsGranularity,
  fetchAnalyticsDimensions,
  formatAnalyticsDuration,
  type HoursMode
} from './api'

export function DimensionReportTab({
  workspaceId,
  dimensionType,
  granularity,
  hoursMode,
  title
}: {
  workspaceId: string
  dimensionType: AnalyticsDimensionType
  granularity: AnalyticsGranularity
  hoursMode: HoursMode
  title: string
}) {
  const { t } = useLingui()
  const query = useQuery({
    queryKey: ['analytics-dimension', workspaceId, dimensionType, granularity, hoursMode],
    queryFn: () => fetchAnalyticsDimensions({ workspaceId, dimensionType, granularity, hoursMode }),
    enabled: Boolean(workspaceId)
  })

  if (query.isLoading) {
    return <Skeleton className="h-72 w-full rounded-xl" />
  }

  if (query.error) {
    return (
      <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
        {query.error.message}
      </div>
    )
  }

  const rows = query.data?.rows ?? []
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-4 w-4" />}
        title={t`No ${title} data in range`}
        description={t`Dimensional rollup buckets populate automatically as conversations are created and resolved.`}
      />
    )
  }

  const maxOpened = Math.max(1, ...rows.map((r) => r.conversationsOpened))

  return (
    <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {hoursMode === 'business' ? (
              <Trans>Showing business-hours adjusted response and resolution times</Trans>
            ) : (
              <Trans>Showing calendar-hours response and resolution times</Trans>
            )}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border/80 text-muted-foreground">
              <th className="pb-2.5 text-start font-medium">{title}</th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>Opened</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>Resolved</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>Reopened</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>Avg FRT</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>Avg Resolution</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>SLA %</Trans>
              </th>
              <th className="pb-2.5 text-end font-medium">
                <Trans>CSAT</Trans>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map((row) => {
              const barPct = Math.max(4, Math.round((row.conversationsOpened / maxOpened) * 100))
              return (
                <tr key={row.dimensionKey}>
                  <td className="py-3 pe-4">
                    <div className="font-medium text-foreground">{row.displayName}</div>
                    <div className="mt-1 h-1.5 w-36 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {row.conversationsOpened}
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {row.conversationsResolved}
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">{row.reopenedCount}</td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {formatAnalyticsDuration(row.avgFirstResponseMs)}
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {formatAnalyticsDuration(row.avgResolutionMs)}
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {row.slaPercent === null ? '—' : `${row.slaPercent}%`}
                  </td>
                  <td className="py-3 text-end font-mono tabular-nums">
                    {row.csatAverage === null ? '—' : `${row.csatAverage} (${row.csatCount})`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
