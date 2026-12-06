import type { AnalyticsDashboardResponseDto } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { Activity, Bot, Clock, Coins, Inbox, ShieldCheck, Smile, Timer } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { buildApiUrl } from '@/lib/api'
import { cn } from '@/lib/utils'

interface AnalyticsDashboardProps {
  workspaceId: string
}

async function fetchAnalytics(workspaceId: string, granularity: 'hour' | 'day') {
  const response = await fetch(
    buildApiUrl(`/api/v1/workspaces/${workspaceId}/analytics/dashboard?granularity=${granularity}`),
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

export function AnalyticsDashboard({ workspaceId }: AnalyticsDashboardProps) {
  const [granularity, setGranularity] = useState<'hour' | 'day'>('day')
  const query = useQuery({
    queryKey: ['analytics-dashboard', workspaceId, granularity],
    queryFn: () => fetchAnalytics(workspaceId, granularity),
    enabled: Boolean(workspaceId)
  })
  const data = query.data
  const maxVolume = Math.max(1, ...(data?.series.map((point) => point.conversationsOpened) ?? [1]))
  const csatScore = data?.totals.csatAverage ?? null
  const csatPercent = csatScore !== null ? Math.min(100, Math.round((csatScore / 5) * 100)) : 0

  return (
    <PageShell>
      <PageHeader
        title="Analytics"
        description="Conversation operations, AI deflection, SLA compliance, CSAT, and token spend."
        badge={
          <Badge dot pill tone="success">
            Incremental Rollups
          </Badge>
        }
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-1">
            {(['day', 'hour'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setGranularity(value)}
                className={cn(
                  'cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition-colors',
                  granularity === value
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {value === 'day' ? 'Daily' : 'Hourly'}
              </button>
            ))}
          </div>
        }
      />

      <PageContent maxWidth="xl">
        {query.isLoading ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-7 w-16" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </div>
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        ) : null}

        {query.error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
            {query.error.message}
          </div>
        ) : null}

        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                label="Volume"
                value={String(data.totals.conversationsOpened)}
                detail={`${data.totals.conversationsResolved} resolved`}
                icon={<Inbox className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label="First Response"
                value={formatMs(data.totals.avgFirstResponseMs)}
                detail="Average across channels"
                icon={<Timer className="h-4 w-4" />}
              />
              <StatCard
                label="Resolution Time"
                value={formatMs(data.totals.avgResolutionMs)}
                detail="Creation to resolution"
                icon={<Clock className="h-4 w-4" />}
              />
              <StatCard
                label="SLA Met"
                value={data.totals.slaPercent === null ? '—' : `${data.totals.slaPercent}%`}
                detail="Resolution target met"
                icon={<ShieldCheck className="h-4 w-4 text-success" />}
              />
              <StatCard
                label="AI Deflection"
                value={
                  data.totals.aiDeflectionPercent === null
                    ? '—'
                    : `${data.totals.aiDeflectionPercent}%`
                }
                detail={`${data.totals.aiDeflected} AI resolutions`}
                icon={<Bot className="h-4 w-4 text-primary-text" />}
              />
              <StatCard
                label="AI Spend"
                value={`$${data.totals.aiCostUsd.toFixed(4)}`}
                detail={`${data.totals.aiTokensTotal.toLocaleString()} tokens`}
                icon={<Coins className="h-4 w-4" />}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
              <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Conversation Volume</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Opened threads per {granularity} bucket
                    </p>
                  </div>
                  <Badge>
                    {data.range.from.slice(0, 10)} → {data.range.to.slice(0, 10)}
                  </Badge>
                </div>

                {data.series.length === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-4 w-4" />}
                    title="No volume data in range"
                    description="Volume bars appear automatically as conversations are opened across channels."
                  />
                ) : (
                  <div className="relative h-60 pt-4">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-4 bottom-0 flex flex-col justify-between"
                    >
                      {[0, 1, 2, 3].map((row) => (
                        <div key={row} className="w-full border-b border-dashed border-border/60" />
                      ))}
                    </div>
                    <div className="relative z-10 flex h-full items-end gap-1.5">
                      {data.series.map((point) => {
                        const heightPct = Math.max(
                          4,
                          Math.round((point.conversationsOpened / maxVolume) * 100)
                        )
                        return (
                          <div
                            key={`${point.bucketStart}:${point.channel}`}
                            className="group relative flex h-full min-w-1.5 flex-1 flex-col items-center justify-end"
                          >
                            <div className="pointer-events-none absolute -top-7 z-20 hidden whitespace-nowrap rounded-md border border-border bg-popover px-2 py-0.5 font-mono type-micro text-foreground shadow-md group-hover:block">
                              {point.bucketStart.slice(0, 10)} · {point.conversationsOpened}
                            </div>
                            <div
                              className="w-full rounded-t-md bg-gradient-to-t from-primary/70 to-primary transition-[opacity,filter] duration-150 group-hover:brightness-110"
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </section>

              <section className="flex flex-col justify-between rounded-xl border border-border/80 bg-card p-5 surface-elevated">
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-foreground">Customer Satisfaction</h2>
                    <Smile className="h-4 w-4 text-primary-text" />
                  </div>
                  <div className="mt-4 flex items-baseline gap-2">
                    <p className="text-4xl font-semibold tracking-tight tabular-nums text-foreground">
                      {csatScore ?? '—'}
                    </p>
                    {csatScore !== null ? (
                      <span className="font-mono text-xs text-subtle-foreground">/ 5.0</span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {data.totals.csatCount} post-resolution ratings
                  </p>
                  <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300"
                      style={{ width: `${csatPercent}%` }}
                    />
                  </div>
                </div>

                <div className="mt-6 rounded-xl border border-border/70 bg-background/60 p-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-foreground">Rollup Engine</h3>
                    <Badge dot pill tone="success">
                      Healthy
                    </Badge>
                  </div>
                  <p className="mt-2 type-caption leading-relaxed text-muted-foreground">
                    Metrics are served from hourly and daily rollup tables rather than raw timeline
                    scans, keeping dashboard queries bounded as volume scales.
                  </p>
                </div>
              </section>
            </div>
          </>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
