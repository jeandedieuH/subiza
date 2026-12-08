import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchSlaBreaches } from './api'

export function SlaBreachesTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const [priority, setPriority] = useState('')
  const query = useQuery({
    queryKey: ['analytics-sla-breaches', workspaceId, priority],
    queryFn: () => fetchSlaBreaches(workspaceId, priority || undefined),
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

  const breaches = query.data?.breaches ?? []

  return (
    <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            <Trans>SLA Breaches</Trans>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <Trans>Conversations that exceeded first-response or resolution SLA targets</Trans>
          </p>
        </div>
        <div className="w-40">
          <Select
            aria-label={t`Filter by priority`}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="">{t`All priorities`}</option>
            <option value="urgent">{t`Urgent`}</option>
            <option value="high">{t`High`}</option>
            <option value="normal">{t`Normal`}</option>
            <option value="low">{t`Low`}</option>
          </Select>
        </div>
      </div>

      {breaches.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="h-4 w-4" />}
          title={t`No SLA breaches`}
          description={t`All conversations within the selected range met their SLA targets.`}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border/80 text-muted-foreground">
                <th className="pb-2 text-start font-medium">
                  <Trans>Conversation</Trans>
                </th>
                <th className="pb-2 text-start font-medium">
                  <Trans>Channel</Trans>
                </th>
                <th className="pb-2 text-start font-medium">
                  <Trans>Priority</Trans>
                </th>
                <th className="pb-2 text-start font-medium">
                  <Trans>Assignee</Trans>
                </th>
                <th className="pb-2 text-start font-medium">
                  <Trans>Breach</Trans>
                </th>
                <th className="pb-2 text-end font-medium">
                  <Trans>Created</Trans>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {breaches.map((b) => (
                <tr key={b.conversationId}>
                  <td className="py-2.5 font-medium">
                    <Link
                      to="/inbox/$view/{-$conversationId}"
                      params={{ view: 'all_open', conversationId: b.conversationId }}
                      className="text-primary-text hover:underline"
                    >
                      {b.subject ?? b.conversationId}
                    </Link>
                  </td>
                  <td className="py-2.5">{b.channel}</td>
                  <td className="py-2.5">
                    <Badge tone={b.priority === 'urgent' ? 'destructive' : 'warning'}>
                      {b.priority}
                    </Badge>
                  </td>
                  <td className="py-2.5 text-muted-foreground">{b.assigneeName ?? '—'}</td>
                  <td className="py-2.5">
                    <Badge tone="destructive">{b.breachType.replace('_', ' ')}</Badge>
                  </td>
                  <td className="py-2.5 text-end font-mono tabular-nums text-muted-foreground">
                    {b.createdAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
