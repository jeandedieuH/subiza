import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { ArrowRightLeft, Bot, CheckCircle2 } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { StatCard } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchAiHandoffs } from './api'

export function AiHandoffTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const query = useQuery({
    queryKey: ['analytics-ai-handoffs', workspaceId],
    queryFn: () => fetchAiHandoffs(workspaceId),
    enabled: Boolean(workspaceId)
  })

  if (query.isLoading) return <Skeleton className="h-72 w-full rounded-xl" />
  if (query.error) {
    return (
      <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-4 text-xs text-destructive">
        {query.error.message}
      </div>
    )
  }

  const data = query.data
  if (!data) return null

  const maxReasonCount = Math.max(1, ...data.reasons.map((r) => r.count))

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label={t`AI Resolved`}
          value={String(data.totals.aiResolvedCount)}
          detail={t`Closed without human intervention`}
          icon={<CheckCircle2 className="h-4 w-4 text-success" />}
          accent
        />
        <StatCard
          label={t`AI Handed Off`}
          value={String(data.totals.aiHandedOffCount)}
          detail={t`Escalated to human agents`}
          icon={<ArrowRightLeft className="h-4 w-4 text-warning" />}
        />
        <StatCard
          label={t`Deflection Rate`}
          value={data.totals.deflectionPercent === null ? '—' : `${data.totals.deflectionPercent}%`}
          detail={t`Share resolved autonomously`}
          icon={<Bot className="h-4 w-4 text-primary-text" />}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
          <h2 className="text-sm font-semibold text-foreground">
            <Trans>AI Handoff Reasons</Trans>
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-muted-foreground">
            <Trans>Why AI assistants escalated threads to human agents</Trans>
          </p>
          {data.reasons.length === 0 ? (
            <EmptyState
              icon={<ArrowRightLeft className="h-4 w-4" />}
              title={t`No handoffs recorded`}
              description={t`Handoff reasons appear when AI assistants escalate conversations.`}
            />
          ) : (
            <div className="space-y-3">
              {data.reasons.map((item) => (
                <div key={item.reason} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{item.reason}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {item.count}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${Math.max(4, Math.round((item.count / maxReasonCount) * 100))}%`
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated">
          <h2 className="text-sm font-semibold text-foreground">
            <Trans>AI Assistants Performance</Trans>
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-muted-foreground">
            <Trans>Autonomous resolutions vs. handoffs per assistant</Trans>
          </p>
          {data.assistants.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <Trans>No assistant rollups available yet.</Trans>
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border/70 text-muted-foreground">
                    <th className="pb-2 text-start font-medium">
                      <Trans>Assistant</Trans>
                    </th>
                    <th className="pb-2 text-end font-medium">
                      <Trans>Handled</Trans>
                    </th>
                    <th className="pb-2 text-end font-medium">
                      <Trans>AI Resolved</Trans>
                    </th>
                    <th className="pb-2 text-end font-medium">
                      <Trans>Handed Off</Trans>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.assistants.map((a) => (
                    <tr key={a.dimensionKey}>
                      <td className="py-2.5 font-medium text-foreground">{a.displayName}</td>
                      <td className="py-2.5 text-end font-mono tabular-nums">
                        {a.conversationsOpened}
                      </td>
                      <td className="py-2.5 text-end font-mono tabular-nums text-success">
                        {a.aiResolvedCount}
                      </td>
                      <td className="py-2.5 text-end font-mono tabular-nums text-warning">
                        {a.aiHandedOffCount}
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
