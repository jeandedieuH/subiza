import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Smile, Star } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchCsatResponses } from './api'

export function CsatResponsesTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const [scoreFilter, setScoreFilter] = useState<string>('')
  const query = useQuery({
    queryKey: ['analytics-csat-responses', workspaceId, scoreFilter],
    queryFn: () => fetchCsatResponses(workspaceId, scoreFilter ? Number(scoreFilter) : undefined),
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
  const maxHist = Math.max(1, ...data.histogram.map((h) => h.count))

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            <Trans>Rating Distribution</Trans>
          </h2>
          <Smile className="h-4 w-4 text-primary-text" />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-3xl font-semibold tabular-nums">{data.average ?? '—'}</span>
          <span className="text-xs text-muted-foreground">/ 5.0 ({data.totalCount})</span>
        </div>
        <div className="space-y-2">
          {data.histogram.map((bucket) => (
            <div key={bucket.score} className="flex items-center gap-2 text-xs">
              <span className="flex w-10 items-center gap-1 font-mono">
                {bucket.score}
                <Star className="h-3 w-3 text-warning" />
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.round((bucket.count / maxHist) * 100)}%` }}
                />
              </div>
              <span className="w-8 text-end font-mono tabular-nums text-muted-foreground">
                {bucket.count}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border/80 bg-card p-5 surface-elevated space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            <Trans>Customer Comments</Trans>
          </h2>
          <div className="w-36">
            <Select
              aria-label={t`Filter by rating`}
              value={scoreFilter}
              onChange={(e) => setScoreFilter(e.target.value)}
            >
              <option value="">{t`All ratings`}</option>
              <option value="5">5 ★</option>
              <option value="4">4 ★</option>
              <option value="3">3 ★</option>
              <option value="2">2 ★</option>
              <option value="1">1 ★</option>
            </Select>
          </div>
        </div>

        {data.responses.length === 0 ? (
          <EmptyState
            icon={<Smile className="h-4 w-4" />}
            title={t`No CSAT responses yet`}
            description={t`Customer ratings appear here after resolved conversations are scored.`}
          />
        ) : (
          <div className="divide-y divide-border/60">
            {data.responses.map((r) => (
              <div key={r.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={r.score >= 4 ? 'success' : r.score === 3 ? 'warning' : 'destructive'}
                    >
                      {r.score} ★
                    </Badge>
                    <span className="font-medium text-foreground">
                      {r.contactName ?? t`Customer`}
                    </span>
                    <span className="text-muted-foreground">{r.channel}</span>
                  </div>
                  <span className="font-mono type-micro text-muted-foreground">
                    {r.submittedAt.slice(0, 10)}
                  </span>
                </div>
                {r.comment ? <p className="text-xs text-muted-foreground">{r.comment}</p> : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
