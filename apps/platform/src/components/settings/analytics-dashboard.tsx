import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { AnalyticsDimensionType } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Bot,
  Clock,
  Coins,
  Download,
  Inbox,
  ShieldCheck,
  Smile,
  Timer
} from 'lucide-react'
import { useState } from 'react'
import { AiHandoffTab } from '@/components/analytics/ai-handoff-tab'
import {
  type AnalyticsGranularity,
  fetchAnalyticsDashboard,
  formatAnalyticsDuration,
  getAnalyticsExportCsvUrl,
  type HoursMode
} from '@/components/analytics/api'
import { CsatResponsesTab } from '@/components/analytics/csat-responses-tab'
import { DimensionReportTab } from '@/components/analytics/dimension-report-tab'
import { LiveViewTab } from '@/components/analytics/live-view-tab'
import { SlaBreachesTab } from '@/components/analytics/sla-breaches-tab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

interface AnalyticsDashboardProps {
  workspaceId: string
}

type AnalyticsTabId =
  | 'overview'
  | 'live'
  | 'agent'
  | 'team'
  | 'channel'
  | 'label'
  | 'ai_handoffs'
  | 'sla_breaches'
  | 'csat'

export function AnalyticsDashboard({ workspaceId }: AnalyticsDashboardProps) {
  const { t } = useLingui()
  const [activeTab, setActiveTab] = useState<AnalyticsTabId>('overview')
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('day')
  const [hoursMode, setHoursMode] = useState<HoursMode>('calendar')

  const query = useQuery({
    queryKey: ['analytics-dashboard', workspaceId, granularity, hoursMode],
    queryFn: () => fetchAnalyticsDashboard({ workspaceId, granularity, hoursMode }),
    enabled: Boolean(workspaceId) && activeTab === 'overview'
  })

  const data = query.data
  const maxVolume = Math.max(1, ...(data?.series.map((point) => point.conversationsOpened) ?? [1]))
  const csatScore = data?.totals.csatAverage ?? null
  const csatPercent = csatScore !== null ? Math.min(100, Math.round((csatScore / 5) * 100)) : 0

  const exportReport: 'overview' | AnalyticsDimensionType =
    activeTab === 'agent' ||
    activeTab === 'team' ||
    activeTab === 'channel' ||
    activeTab === 'label'
      ? activeTab
      : activeTab === 'ai_handoffs'
        ? 'ai_assistant'
        : 'overview'

  const tabs: Array<{ id: AnalyticsTabId; label: string }> = [
    { id: 'overview', label: t`Overview` },
    { id: 'live', label: t`Live View` },
    { id: 'agent', label: t`Agents` },
    { id: 'team', label: t`Teams` },
    { id: 'channel', label: t`Channels` },
    { id: 'label', label: t`Labels` },
    { id: 'ai_handoffs', label: t`AI & Handoff` },
    { id: 'sla_breaches', label: t`SLA Breaches` },
    { id: 'csat', label: t`CSAT Responses` }
  ]

  return (
    <PageShell>
      <PageHeader
        title={t`Analytics`}
        description={t`Dimensional operations, live queue capacity, AI handoff reasons, SLA breaches, and CSAT.`}
        badge={
          <Badge dot pill tone="success">
            <Trans>Dimensional Rollups</Trans>
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-1">
              {(['calendar', 'business'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setHoursMode(mode)}
                  className={cn(
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    hoursMode === mode
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {mode === 'calendar' ? t`Calendar Hours` : t`Business Hours`}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-1">
              {(['day', 'hour'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setGranularity(value)}
                  className={cn(
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    granularity === value
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {value === 'day' ? t`Daily` : t`Hourly`}
                </button>
              ))}
            </div>

            {workspaceId ? (
              <a
                href={getAnalyticsExportCsvUrl({
                  workspaceId,
                  report: exportReport,
                  granularity,
                  hoursMode
                })}
                download
              >
                <Button type="button" variant="secondary" size="xs">
                  <Download className="h-3.5 w-3.5" />
                  <Trans>Export CSV</Trans>
                </Button>
              </a>
            ) : null}
          </div>
        }
      />

      <PageContent maxWidth="xl">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/80 pb-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                activeTab === tab.id
                  ? 'bg-accent text-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'live' ? <LiveViewTab workspaceId={workspaceId} /> : null}
        {activeTab === 'agent' ? (
          <DimensionReportTab
            workspaceId={workspaceId}
            dimensionType="agent"
            granularity={granularity}
            hoursMode={hoursMode}
            title={t`Agents`}
          />
        ) : null}
        {activeTab === 'team' ? (
          <DimensionReportTab
            workspaceId={workspaceId}
            dimensionType="team"
            granularity={granularity}
            hoursMode={hoursMode}
            title={t`Teams`}
          />
        ) : null}
        {activeTab === 'channel' ? (
          <DimensionReportTab
            workspaceId={workspaceId}
            dimensionType="channel"
            granularity={granularity}
            hoursMode={hoursMode}
            title={t`Channels`}
          />
        ) : null}
        {activeTab === 'label' ? (
          <DimensionReportTab
            workspaceId={workspaceId}
            dimensionType="label"
            granularity={granularity}
            hoursMode={hoursMode}
            title={t`Labels`}
          />
        ) : null}
        {activeTab === 'ai_handoffs' ? <AiHandoffTab workspaceId={workspaceId} /> : null}
        {activeTab === 'sla_breaches' ? <SlaBreachesTab workspaceId={workspaceId} /> : null}
        {activeTab === 'csat' ? <CsatResponsesTab workspaceId={workspaceId} /> : null}

        {activeTab === 'overview' ? (
          <>
            {query.isLoading ? (
              <div className="space-y-6">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-border/80 bg-card p-4 space-y-3"
                    >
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
                    label={t`Volume`}
                    value={String(data.totals.conversationsOpened)}
                    detail={t`${data.totals.conversationsResolved} resolved · ${data.totals.reopenedCount ?? 0} reopened`}
                    icon={<Inbox className="h-4 w-4 text-primary-text" />}
                    accent
                  />
                  <StatCard
                    label={t`First Response`}
                    value={formatAnalyticsDuration(data.totals.avgFirstResponseMs)}
                    detail={
                      hoursMode === 'business' ? t`Business hours avg` : t`Calendar hours avg`
                    }
                    icon={<Timer className="h-4 w-4" />}
                  />
                  <StatCard
                    label={t`Resolution Time`}
                    value={formatAnalyticsDuration(data.totals.avgResolutionMs)}
                    detail={
                      hoursMode === 'business' ? t`Business hours avg` : t`Creation to resolution`
                    }
                    icon={<Clock className="h-4 w-4" />}
                  />
                  <StatCard
                    label={t`SLA Met`}
                    value={data.totals.slaPercent === null ? '—' : `${data.totals.slaPercent}%`}
                    detail={t`Resolution target met`}
                    icon={<ShieldCheck className="h-4 w-4 text-success" />}
                  />
                  <StatCard
                    label={t`AI Deflection`}
                    value={
                      data.totals.aiDeflectionPercent === null
                        ? '—'
                        : `${data.totals.aiDeflectionPercent}%`
                    }
                    detail={t`${data.totals.aiDeflected} AI resolutions`}
                    icon={<Bot className="h-4 w-4 text-primary-text" />}
                  />
                  <StatCard
                    label={t`AI Spend`}
                    value={`$${data.totals.aiCostUsd.toFixed(4)}`}
                    detail={t`${data.totals.aiTokensTotal.toLocaleString()} tokens`}
                    icon={<Coins className="h-4 w-4" />}
                  />
                </div>

                <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
                  <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-foreground">
                          <Trans>Conversation Volume</Trans>
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {granularity === 'day' ? (
                            <Trans>Opened threads per day bucket</Trans>
                          ) : (
                            <Trans>Opened threads per hour bucket</Trans>
                          )}
                        </p>
                      </div>
                      <Badge>
                        {data.range.from.slice(0, 10)} → {data.range.to.slice(0, 10)}
                      </Badge>
                    </div>

                    {data.series.length === 0 ? (
                      <EmptyState
                        icon={<Activity className="h-4 w-4" />}
                        title={t`No volume data in range`}
                        description={t`Volume bars appear automatically as conversations are opened across channels.`}
                      />
                    ) : (
                      <div className="relative h-60 pt-4">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-4 bottom-0 flex flex-col justify-between"
                        >
                          {[0, 1, 2, 3].map((row) => (
                            <div
                              key={row}
                              className="w-full border-b border-dashed border-border/60"
                            />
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
                        <h2 className="text-sm font-semibold text-foreground">
                          <Trans>Customer Satisfaction</Trans>
                        </h2>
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
                        <Plural
                          value={data.totals.csatCount}
                          one="# post-resolution rating"
                          other="# post-resolution ratings"
                          comment="Count of customer satisfaction survey responses"
                        />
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
                        <h3 className="text-xs font-semibold text-foreground">
                          <Trans>Rollup Engine</Trans>
                        </h3>
                        <Badge dot pill tone="success">
                          <Trans>Healthy</Trans>
                        </Badge>
                      </div>
                      <p className="mt-2 type-caption leading-relaxed text-muted-foreground">
                        <Trans>
                          Metrics are served from hourly and daily dimensional rollup tables rather
                          than raw timeline scans, keeping dashboard queries bounded as volume
                          scales.
                        </Trans>
                      </p>
                    </div>
                  </section>
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
