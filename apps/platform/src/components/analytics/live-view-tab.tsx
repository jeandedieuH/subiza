import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Activity, Bot, Clock, Inbox, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { StatCard } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchLiveAnalytics } from './api'

export function LiveViewTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const query = useQuery({
    queryKey: ['analytics-live', workspaceId],
    queryFn: () => fetchLiveAnalytics(workspaceId),
    enabled: Boolean(workspaceId),
    refetchInterval: 15_000
  })

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (query.error) {
    return (
      <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
        {query.error.message}
      </div>
    )
  }

  const data = query.data
  if (!data) return null

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={t`Open Conversations`}
          value={String(data.counts.open)}
          detail={t`Currently active in inbox`}
          icon={<Inbox className="h-4 w-4 text-primary-text" />}
          accent
        />
        <StatCard
          label={t`Pending AI`}
          value={String(data.counts.pendingAi)}
          detail={t`Handled by AI assistants`}
          icon={<Bot className="h-4 w-4 text-primary-text" />}
        />
        <StatCard
          label={t`Unassigned`}
          value={String(data.counts.unassigned)}
          detail={t`Waiting for agent claim`}
          icon={<Activity className="h-4 w-4 text-warning" />}
        />
        <StatCard
          label={t`Unattended`}
          value={String(data.counts.unattended)}
          detail={t`No first response yet`}
          icon={<Clock className="h-4 w-4 text-destructive" />}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                <Trans>Agent Availability & Capacity</Trans>
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <Trans>Live active chats vs. configured capacity</Trans>
              </p>
            </div>
            <Badge pill>{data.agents.length}</Badge>
          </div>
          <div className="space-y-3">
            {data.agents.map((agent) => {
              const pct =
                agent.maxConcurrentChats > 0
                  ? Math.min(100, Math.round((agent.activeChats / agent.maxConcurrentChats) * 100))
                  : 0
              const tone =
                agent.presenceStatus === 'online'
                  ? 'success'
                  : agent.presenceStatus === 'away'
                    ? 'warning'
                    : 'neutral'
              return (
                <div key={agent.userId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{agent.name}</span>
                      <span className="ms-2 text-muted-foreground">{agent.email}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge dot pill tone={tone}>
                        {agent.presenceStatus}
                      </Badge>
                      <span className="font-mono tabular-nums text-foreground">
                        {agent.activeChats}/{agent.maxConcurrentChats}
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                <Trans>Team Queue Load</Trans>
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <Trans>Open and unassigned threads per team</Trans>
              </p>
            </div>
            <Users className="h-4 w-4 text-muted-foreground" />
          </div>
          {data.teams.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <Trans>No teams configured in this workspace.</Trans>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/70 text-start text-muted-foreground">
                    <th className="pb-2 text-start font-medium">
                      <Trans>Team</Trans>
                    </th>
                    <th className="pb-2 text-end font-medium">
                      <Trans>Open</Trans>
                    </th>
                    <th className="pb-2 text-end font-medium">
                      <Trans>Unassigned</Trans>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.teams.map((team) => (
                    <tr key={team.teamId}>
                      <td className="py-2.5 font-medium text-foreground">{team.name}</td>
                      <td className="py-2.5 text-end font-mono tabular-nums">{team.openChats}</td>
                      <td className="py-2.5 text-end font-mono tabular-nums text-warning">
                        {team.unassignedChats}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
