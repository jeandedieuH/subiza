import type { AnalyticsDashboardResponseDto } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

interface AnalyticsDashboardProps {
  workspaceId: string
}

async function fetchAnalytics(workspaceId: string, granularity: 'hour' | 'day') {
  const response = await fetch(
    `/api/v1/workspaces/${workspaceId}/analytics/dashboard?granularity=${granularity}`,
    { credentials: 'include' }
  )
  if (!response.ok) throw new Error(`Analytics request failed (${response.status})`)
  return (await response.json()) as AnalyticsDashboardResponseDto
}

function formatMs(value: number | null) {
  if (value === null) return '—'
  if (value < 60_000) return `${Math.round(value / 1000)}s`
  if (value < 3_600_000) return `${Math.round(value / 60_000)}m`
  return `${(value / 3_600_000).toFixed(1)}h`
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="type-micro uppercase tracking-wider text-subtle-foreground">{label}</p>
      <p className="mt-2 font-semibold text-2xl tabular-nums">{value}</p>
      <p className="mt-1 text-muted-foreground text-xs">{detail}</p>
    </div>
  )
}

export function AnalyticsDashboard({ workspaceId }: AnalyticsDashboardProps) {
  const [granularity, setGranularity] = useState<'hour' | 'day'>('day')
  const query = useQuery({
    queryKey: ['analytics-dashboard', workspaceId, granularity],
    queryFn: () => fetchAnalytics(workspaceId, granularity),
    enabled: Boolean(workspaceId)
  })
  const data = query.data
  const maxVolume = Math.max(1, ...(data?.series.map((point) => point.conversationsOpened) ?? [1]))

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-semibold text-2xl">Analytics</h1>
            <p className="mt-1 text-muted-foreground text-sm">
              Conversation operations, AI deflection, SLA, CSAT, and token spend from incremental
              Postgres rollups.
            </p>
          </div>
          <div className="flex rounded-md border border-border p-1">
            {(['day', 'hour'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setGranularity(value)}
                className={`rounded px-3 py-1 text-xs ${granularity === value ? 'bg-accent font-medium' : 'text-muted-foreground'}`}
              >
                {value === 'day' ? 'Daily' : 'Hourly'}
              </button>
            ))}
          </div>
        </div>

        {query.isLoading ? (
          <div className="rounded-lg border border-border p-8 text-center text-muted-foreground text-sm">
            Loading analytics…
          </div>
        ) : null}
        {query.error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-destructive text-sm">
            {query.error.message}
          </div>
        ) : null}

        {data ? (
          <>
            <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
              <MetricCard
                label="Volume"
                value={String(data.totals.conversationsOpened)}
                detail={`${data.totals.conversationsResolved} resolved`}
              />
              <MetricCard
                label="First response"
                value={formatMs(data.totals.avgFirstResponseMs)}
                detail="Average across channels"
              />
              <MetricCard
                label="Resolution"
                value={formatMs(data.totals.avgResolutionMs)}
                detail="Creation to resolution"
              />
              <MetricCard
                label="SLA"
                value={data.totals.slaPercent === null ? '—' : `${data.totals.slaPercent}%`}
                detail="Resolution target met"
              />
              <MetricCard
                label="AI deflection"
                value={
                  data.totals.aiDeflectionPercent === null
                    ? '—'
                    : `${data.totals.aiDeflectionPercent}%`
                }
                detail={`${data.totals.aiDeflected} AI resolutions`}
              />
              <MetricCard
                label="BYOK spend"
                value={`$${data.totals.aiCostUsd.toFixed(4)}`}
                detail={`${data.totals.aiTokensTotal.toLocaleString()} tokens`}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
              <section className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-medium text-sm">Conversation volume</h2>
                  <span className="text-muted-foreground text-xs">
                    {data.range.from.slice(0, 10)} → {data.range.to.slice(0, 10)}
                  </span>
                </div>
                <div className="flex h-56 items-end gap-1">
                  {data.series.map((point) => (
                    <div
                      key={`${point.bucketStart}:${point.channel}`}
                      className="group flex min-w-1 flex-1 flex-col items-center justify-end"
                      title={`${point.bucketStart}: ${point.conversationsOpened}`}
                    >
                      <div
                        className="w-full rounded-t bg-primary/80 transition-colors group-hover:bg-primary"
                        style={{
                          height: `${Math.max(2, (point.conversationsOpened / maxVolume) * 100)}%`
                        }}
                      />
                    </div>
                  ))}
                </div>
              </section>
              <section className="rounded-lg border border-border bg-card p-4">
                <h2 className="font-medium text-sm">Customer satisfaction</h2>
                <p className="mt-4 font-semibold text-4xl tabular-nums">
                  {data.totals.csatAverage ?? '—'}
                </p>
                <p className="mt-1 text-muted-foreground text-xs">
                  {data.totals.csatCount} post-resolution ratings
                </p>
                <div className="mt-5 border-border border-t pt-4">
                  <h3 className="font-medium text-xs">Rollup status</h3>
                  <p className="mt-2 text-muted-foreground text-xs leading-5">
                    Metrics are served from hourly/daily rollup tables rather than raw timeline
                    scans, keeping dashboard queries bounded as event volume grows.
                  </p>
                </div>
              </section>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
