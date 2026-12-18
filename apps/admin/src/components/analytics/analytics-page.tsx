import { PLAN_TIER_VALUES } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Bot,
  Clock,
  Coins,
  Download,
  Gauge,
  Inbox,
  ShieldCheck,
  Smile,
  Timer
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { fetchAdminAiEconomics, fetchAdminAnalytics } from '@/lib/admin-api'
import { cn } from '@/lib/utils'

function formatMs(value: number | null) {
  if (value === null) return '—'
  if (value < 60_000) return `${Math.round(value / 1000)}s`
  if (value < 3_600_000) return `${Math.round(value / 60_000)}m`
  return `${(value / 3_600_000).toFixed(1)}h`
}

export function AnalyticsPage() {
  const [granularity, setGranularity] = useState<'hour' | 'day'>('day')
  const [days, setDays] = useState(30)
  const [planTier, setPlanTier] = useState('all')

  const analyticsQuery = useQuery({
    queryKey: ['admin-analytics', granularity, days, planTier],
    queryFn: () => fetchAdminAnalytics({ granularity, days, planTier })
  })

  const economicsQuery = useQuery({
    queryKey: ['admin-ai-economics', days],
    queryFn: () => fetchAdminAiEconomics(days)
  })

  const data = analyticsQuery.data
  const econ = economicsQuery.data
  const maxVolume = Math.max(1, ...(data?.series.map((p) => p.conversationsOpened) ?? [1]))

  function exportCsv() {
    if (!econ) return
    const lines = [
      'provider,model,requests,input_tokens,output_tokens,cached_tokens,cost_usd,avg_latency_ms',
      ...econ.byModel.map(
        (m) =>
          `${m.provider},${m.model},${m.requests},${m.inputTokens},${m.outputTokens},${m.cachedTokens},${m.costUsd},${m.avgLatencyMs}`
      )
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `subiza-ai-economics-${days}d.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <PageShell>
      <PageHeader
        title="Analytics & AI Economics"
        description="Cross-tenant support metrics, unit economics per model & tier, cache efficiency, and noisy-neighbor spend."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-8 w-28"
            >
              <option value="7">Last 7d</option>
              <option value="30">Last 30d</option>
              <option value="90">Last 90d</option>
            </Select>
            <Select
              value={planTier}
              onChange={(e) => setPlanTier(e.target.value)}
              className="h-8 w-32"
            >
              <option value="all">All plans</option>
              {PLAN_TIER_VALUES.map((tier) => (
                <option key={tier} value={tier}>
                  {tier}
                </option>
              ))}
            </Select>
            <div className="flex items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-0.5">
              {(['day', 'hour'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={cn(
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium',
                    granularity === g
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground'
                  )}
                >
                  {g === 'day' ? 'Daily' : 'Hourly'}
                </button>
              ))}
            </div>
            <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!econ}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          </div>
        }
      />

      <PageContent maxWidth="xl">
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                label="Volume"
                value={data.totals.conversationsOpened.toLocaleString()}
                detail={`${data.totals.conversationsResolved} resolved`}
                icon={<Inbox className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label="First Response"
                value={formatMs(data.totals.avgFirstResponseMs)}
                icon={<Timer className="h-4 w-4" />}
              />
              <StatCard
                label="Resolution Time"
                value={formatMs(data.totals.avgResolutionMs)}
                icon={<Clock className="h-4 w-4" />}
              />
              <StatCard
                label="SLA Met"
                value={data.totals.slaPercent === null ? '—' : `${data.totals.slaPercent}%`}
                icon={<ShieldCheck className="h-4 w-4 text-success" />}
              />
              <StatCard
                label="AI Deflection"
                value={
                  data.totals.aiDeflectionPercent === null
                    ? '—'
                    : `${data.totals.aiDeflectionPercent}%`
                }
                detail={`${data.totals.aiDeflected} deflected`}
                icon={<Bot className="h-4 w-4 text-primary-text" />}
              />
              <StatCard
                label="CSAT"
                value={data.totals.csatAverage === null ? '—' : `${data.totals.csatAverage}/5`}
                detail={`${data.totals.csatCount} ratings`}
                icon={<Smile className="h-4 w-4" />}
              />
            </div>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Fleet Conversation Volume</CardTitle>
                    <CardDescription>
                      Opened conversations across all tenants ({granularity} buckets)
                    </CardDescription>
                  </div>
                  <Badge>
                    {data.range.from.slice(0, 10)} → {data.range.to.slice(0, 10)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                {data.series.length === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-4 w-4" />}
                    title="No metrics in range"
                    description="Rollup data appears as conversations are processed."
                  />
                ) : (
                  <div className="flex h-52 items-end gap-1.5 pt-4">
                    {data.series.map((pt) => {
                      const heightPct = Math.max(
                        4,
                        Math.round((pt.conversationsOpened / maxVolume) * 100)
                      )
                      return (
                        <div
                          key={pt.bucketStart}
                          className="group relative flex h-full min-w-1.5 flex-1 flex-col items-center justify-end"
                        >
                          <div className="pointer-events-none absolute -top-7 z-20 hidden whitespace-nowrap rounded border border-border bg-popover px-2 py-0.5 font-mono type-micro shadow-md group-hover:block">
                            {pt.bucketStart.slice(0, 10)} · {pt.conversationsOpened}
                          </div>
                          <div
                            className="w-full rounded-t-md bg-gradient-to-t from-primary/70 to-primary"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}

        {econ ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Managed Cloud Spend"
                value={`$${econ.totals.managedSpendUsd.toFixed(4)}`}
                detail={`BYOK: $${econ.totals.byokSpendUsd.toFixed(4)}`}
                icon={<Coins className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label="Total Tokens"
                value={econ.totals.totalTokens.toLocaleString()}
                detail={`${econ.totals.totalRequests.toLocaleString()} LLM calls`}
              />
              <StatCard
                label="Cache Hit Rate"
                value={`${econ.totals.cacheHitPercent}%`}
                detail={`${econ.totals.cachedTokens.toLocaleString()} cached input tokens`}
              />
              <StatCard
                label="Latency (p50 / p95 / p99)"
                value={`${econ.totals.p50LatencyMs ?? '—'} / ${econ.totals.p95LatencyMs ?? '—'} / ${econ.totals.p99LatencyMs ?? '—'}ms`}
                detail={`Fallback rate: ${econ.totals.fallbackPercent}%`}
                icon={<Gauge className="h-4 w-4" />}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Spend &amp; Latency by Model</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Model</th>
                          <th className="px-3 py-2 font-medium">Calls</th>
                          <th className="px-3 py-2 font-medium">Avg Latency</th>
                          <th className="px-3 py-2 font-medium">Spend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {econ.byModel.map((m) => (
                          <tr key={`${m.provider}:${m.model}`}>
                            <td className="px-3 py-2 font-mono">
                              {m.provider}/{m.model}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">{m.requests}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">{m.avgLatencyMs}ms</td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              ${m.costUsd.toFixed(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Top Spending Workspaces</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Workspace</th>
                          <th className="px-3 py-2 font-medium">Plan</th>
                          <th className="px-3 py-2 font-medium">Tokens</th>
                          <th className="px-3 py-2 font-medium">Spend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {econ.topWorkspaces.map((w) => (
                          <tr key={w.workspaceId}>
                            <td className="px-3 py-2">
                              <span className="font-medium">{w.name}</span>
                              <span className="ml-1.5 font-mono type-micro text-muted-foreground">
                                /{w.slug}
                              </span>
                            </td>
                            <td className="px-3 py-2">
                              <Badge pill className="uppercase">
                                {w.planTier}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {w.tokens.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              ${w.costUsd.toFixed(5)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
