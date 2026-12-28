import { Trans, useLingui } from '@lingui/react/macro'
import type { WorkflowRunDto } from '@subiza/shared'
import { Link } from '@tanstack/react-router'
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  SkipForward,
  XCircle
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Select } from '@/components/ui/select'

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return `${Math.floor(diffHr / 24)}d ago`
}

export interface WorkflowRunsTabProps {
  runs: WorkflowRunDto[]
  onRefresh: () => void
}

/**
 * Filterable, expandable workflow execution log showing workflow name, trigger,
 * conversation link, and step-by-step action results.
 */
export function WorkflowRunsTab({ runs, onRefresh }: WorkflowRunsTabProps) {
  const { t } = useLingui()
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null)

  const filteredRuns = useMemo(() => {
    if (statusFilter === 'all') return runs
    if (statusFilter === 'failed') {
      return runs.filter((r) => r.status === 'failed' || r.status === 'partially_failed')
    }
    return runs.filter((r) => r.status === statusFilter)
  }, [runs, statusFilter])

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
        <div>
          <CardTitle>
            <Trans>Execution History</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>Inspect recent deterministic workflow runs and per-action outcomes.</Trans>
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-36">
            <Select
              aria-label={t`Filter runs by status`}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-8 text-xs"
            >
              <option value="all">{t`All statuses`}</option>
              <option value="completed">{t`Completed`}</option>
              <option value="skipped">{t`Skipped`}</option>
              <option value="failed">{t`Failed`}</option>
            </Select>
          </div>
          <Button type="button" variant="secondary" size="xs" onClick={onRefresh}>
            <RefreshCw className="h-3 w-3" />
            <Trans comment="Button refreshing workflow execution history">Refresh</Trans>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {filteredRuns.length > 0 ? (
          <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
            {filteredRuns.map((run) => {
              const isExpanded = expandedRunId === run.id
              const tone =
                run.status === 'completed'
                  ? 'success'
                  : run.status === 'skipped'
                    ? 'neutral'
                    : run.status === 'partially_failed'
                      ? 'warning'
                      : 'destructive'

              return (
                <div key={run.id} className="text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedRunId(isExpanded ? null : run.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/40"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      )}
                      <Badge pill dot tone={tone}>
                        {run.status.replaceAll('_', ' ')}
                      </Badge>
                      <span className="truncate font-semibold text-foreground">
                        {run.workflowName ?? run.workflowId}
                      </span>
                      <span className="hidden rounded border border-border/80 bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                        {run.triggerType}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-subtle-foreground">
                      <span className="hidden truncate max-w-52 md:inline">
                        {run.error ??
                          run.actionResults
                            .map((r) => r.actionType.replaceAll('_', ' '))
                            .join(' → ')}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatRelative(run.createdAt)}
                      </span>
                    </div>
                  </button>

                  {isExpanded ? (
                    <div className="border-t border-border/60 bg-card/50 px-5 py-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="font-mono">
                          {new Date(run.createdAt).toLocaleString()} · {run.triggerType}
                        </span>
                        {run.conversationId ? (
                          <Link
                            to="/inbox/$view/{-$conversationId}"
                            params={{ view: 'all_open', conversationId: run.conversationId }}
                            className="inline-flex items-center gap-1 font-medium text-primary-text hover:underline"
                          >
                            <Trans>Open conversation</Trans>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : null}
                      </div>

                      {run.error ? (
                        <div className="rounded-lg border border-destructive/30 bg-destructive-subtle/40 px-3 py-2 font-mono text-[11px] text-destructive">
                          {run.error}
                        </div>
                      ) : null}

                      <div className="space-y-1.5">
                        {run.actionResults.map((step, idx) => (
                          <div
                            // biome-ignore lint/suspicious/noArrayIndexKey: Step order is immutable per completed run.
                            key={`${step.actionType}-${idx}`}
                            className="flex items-start gap-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2 text-[11px]"
                          >
                            {step.status === 'executed' ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                            ) : step.status === 'skipped' ? (
                              <SkipForward className="mt-0.5 h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                            ) : (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                            )}
                            <div className="min-w-0 flex-1">
                              <span className="font-mono font-medium text-foreground">
                                {step.actionType}
                              </span>
                              {step.detail ? (
                                <span className="ml-2 text-muted-foreground">{step.detail}</span>
                              ) : null}
                              {step.error ? (
                                <p className="mt-0.5 font-mono text-destructive">{step.error}</p>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Activity className="h-4 w-4" />}
            title={statusFilter === 'all' ? t`No workflow runs yet` : t`No runs match this status`}
            description={t`Executions will stream here whenever triggers fire.`}
          />
        )}
      </CardContent>
    </Card>
  )
}
