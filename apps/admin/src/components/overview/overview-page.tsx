import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Coins,
  Gauge,
  MessageSquare,
  Power,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wallet
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmReasonDialog } from '@/components/ui/confirm-reason-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import {
  PageContent,
  PageHeader,
  PageShell,
  SectionCard,
  StatCard
} from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchAdminOverview, saveKillSwitch, syncGatewayModels } from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function OverviewPage() {
  const queryClient = useQueryClient()
  const [killSwitchTarget, setKillSwitchTarget] = useState<
    'active' | 'copilot_only' | 'paused' | null
  >(null)

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: fetchAdminOverview,
    refetchInterval: 30_000
  })

  const syncMutation = useMutation({
    mutationFn: syncGatewayModels,
    onSuccess: async (res) => {
      toast.success('Gateway catalog synced', `${res.created} added, ${res.updated} updated`)
      await queryClient.invalidateQueries({ queryKey: ['admin-models'] })
    },
    onError: (err) => toast.error('Gateway sync failed', err.message)
  })

  const killSwitchMutation = useMutation({
    mutationFn: (input: { mode: 'active' | 'copilot_only' | 'paused'; reason: string }) =>
      saveKillSwitch(input),
    onSuccess: async () => {
      toast.success('Global AI kill switch updated')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-settings'] })
      ])
    },
    onError: (err) => toast.error('Failed to update kill switch', err.message)
  })

  const data = overviewQuery.data

  return (
    <PageShell>
      <PageHeader
        title="Command Center"
        description="Real-time fleet operations, Vercel AI Gateway spend, and anomalies across all workspaces."
        badge={
          <Badge dot pill tone="accent">
            Live Telemetry
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {syncMutation.isPending ? 'Syncing...' : 'Sync Gateway Models'}
            </Button>
            <Link to="/ai">
              <Button size="sm">
                <Sparkles className="h-3.5 w-3.5" />
                AI Studio
              </Button>
            </Link>
          </div>
        }
      />

      <PageContent maxWidth="xl">
        {overviewQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-28" />
              </div>
            ))}
          </div>
        ) : null}

        {overviewQuery.error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
            {overviewQuery.error.message}
          </div>
        ) : null}

        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                label="Workspaces"
                value={String(data.kpis.totalWorkspaces)}
                detail={`${data.kpis.activeWorkspaces7d} active (7d) · ${data.kpis.totalUsers} users`}
                icon={<Building2 className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label="Conversations (30d)"
                value={data.kpis.conversations30d.toLocaleString()}
                detail="Across all tenants"
                icon={<MessageSquare className="h-4 w-4" />}
              />
              <StatCard
                label="AI Deflection (30d)"
                value={
                  data.kpis.aiDeflectionPercent30d === null
                    ? '—'
                    : `${data.kpis.aiDeflectionPercent30d}%`
                }
                detail="Autonomous resolutions"
                icon={<Bot className="h-4 w-4 text-primary-text" />}
              />
              <StatCard
                label="MTD AI Spend"
                value={`$${data.kpis.mtdAiSpendUsd.toFixed(4)}`}
                detail={`$${data.kpis.todayAiSpendUsd.toFixed(4)} today`}
                icon={<Coins className="h-4 w-4" />}
              />
              <StatCard
                label="p95 AI Latency"
                value={data.kpis.p95LatencyMs === null ? '—' : `${data.kpis.p95LatencyMs}ms`}
                detail="Last 7 days"
                icon={<Gauge className="h-4 w-4" />}
              />
              <StatCard
                label="Fallback Rate"
                value={`${data.kpis.aiErrorOrFallbackRatePercent}%`}
                detail="Model failovers (7d)"
                icon={<AlertTriangle className="h-4 w-4" />}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
              <SectionCard
                title="Attention Needed"
                description="Workspaces approaching AI quotas, unhealthy providers, and failed channel or KB syncs."
                actions={
                  <Badge pill tone={data.attention.length > 0 ? 'warning' : 'success'}>
                    {data.attention.length} items
                  </Badge>
                }
              >
                {data.attention.length === 0 ? (
                  <EmptyState
                    icon={<Sparkles className="h-4 w-4 text-success" />}
                    title="All systems nominal"
                    description="No quota alerts, provider failures, or sync errors detected."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {data.attention.map((item) => (
                      <Link
                        key={item.id}
                        to={item.targetPath as never}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/60 px-3.5 py-2.5 text-xs transition-colors hover:border-primary/40 hover:bg-accent/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Badge
                              dot
                              pill
                              tone={
                                item.severity === 'critical'
                                  ? 'destructive'
                                  : item.severity === 'warning'
                                    ? 'warning'
                                    : 'info'
                              }
                            >
                              {item.kind}
                            </Badge>
                            <span className="truncate font-medium text-foreground">
                              {item.title}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-muted-foreground">{item.detail}</p>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      </Link>
                    ))}
                  </div>
                )}
              </SectionCard>

              <div className="space-y-5">
                <SectionCard
                  title="Vercel AI Gateway"
                  description="Managed cloud credit balance & total consumption."
                  actions={<Wallet className="h-4 w-4 text-primary-text" />}
                >
                  {data.gatewayCredits.configured ? (
                    data.gatewayCredits.error ? (
                      <p className="text-xs text-destructive">{data.gatewayCredits.error}</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                          <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                            Available Balance
                          </p>
                          <p className="mt-1 font-mono text-lg font-semibold text-foreground">
                            ${data.gatewayCredits.balance ?? '—'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                          <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                            Total Used
                          </p>
                          <p className="mt-1 font-mono text-lg font-semibold text-foreground">
                            ${data.gatewayCredits.totalUsed ?? '—'}
                          </p>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="space-y-3 text-xs text-muted-foreground">
                      <p>No Vercel AI Gateway API key configured yet.</p>
                      <Link to="/ai">
                        <Button size="sm">Configure Gateway Key</Button>
                      </Link>
                    </div>
                  )}
                </SectionCard>

                <SectionCard
                  title="Global AI Kill Switch"
                  description="Emergency circuit breaker across all Cloud workspaces."
                  actions={<Power className="h-4 w-4 text-warning" />}
                >
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['active', 'Active (Normal)', 'secondary'],
                        ['copilot_only', 'Force Copilot-Only', 'outline'],
                        ['paused', 'Pause All AI', 'destructive']
                      ] as const
                    ).map(([mode, label, variant]) => {
                      const isCurrent = data.killSwitch.mode === mode
                      return (
                        <Button
                          key={mode}
                          size="sm"
                          variant={isCurrent ? 'primary' : variant}
                          disabled={isCurrent || killSwitchMutation.isPending}
                          onClick={() => setKillSwitchTarget(mode)}
                        >
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {label}
                        </Button>
                      )
                    })}
                  </div>
                  {data.killSwitch.reason ? (
                    <p className="mt-2.5 text-xs text-muted-foreground">
                      Active note: <span className="text-foreground">{data.killSwitch.reason}</span>
                    </p>
                  ) : null}
                </SectionCard>
              </div>
            </div>
          </>
        ) : null}
      </PageContent>

      <ConfirmReasonDialog
        open={killSwitchTarget !== null}
        onClose={() => setKillSwitchTarget(null)}
        onConfirm={(reason) => {
          if (killSwitchTarget) {
            killSwitchMutation.mutate({ mode: killSwitchTarget, reason })
          }
        }}
        title={`Set Global AI Mode to "${killSwitchTarget ?? ''}"`}
        description="This immediately affects autonomous AI and Copilot execution across all Cloud workspaces."
        confirmLabel="Apply Kill Switch"
        tone={killSwitchTarget === 'active' ? 'primary' : 'destructive'}
        isPending={killSwitchMutation.isPending}
      />
    </PageShell>
  )
}
