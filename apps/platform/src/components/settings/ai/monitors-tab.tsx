import { Plural, Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BarChart3, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  backfillAiMonitorApi,
  createAiMonitorApi,
  deleteAiMonitorApi,
  fetchAiMonitorMatches,
  fetchAiMonitors
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function MonitorsTab({ workspaceId }: { workspaceId: string }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [descriptionPrompt, setDescriptionPrompt] = useState('')
  const [excludePrompt, setExcludePrompt] = useState('')
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(null)
  const [granularity, setGranularity] = useState<'day' | 'hour'>('day')

  const monitorsQuery = useQuery({
    queryKey: ['ai-monitors', workspaceId],
    queryFn: () => fetchAiMonitors(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const monitors = monitorsQuery.data?.monitors ?? []
  const activeMonitorId = selectedMonitorId ?? monitors[0]?.id ?? null

  const matchesQuery = useQuery({
    queryKey: ['ai-monitor-matches', workspaceId, activeMonitorId, granularity],
    queryFn: () =>
      fetchAiMonitorMatches({
        workspaceId,
        monitorId: activeMonitorId ?? '',
        granularity
      }),
    enabled: Boolean(workspaceId && activeMonitorId)
  })

  const createMutation = useMutation({
    mutationFn: () =>
      createAiMonitorApi({
        workspaceId,
        data: {
          name: name.trim(),
          descriptionPrompt: descriptionPrompt.trim(),
          excludePrompt: excludePrompt.trim() || null,
          enabled: true
        }
      }),
    onSuccess: async (res) => {
      setName('')
      setDescriptionPrompt('')
      setExcludePrompt('')
      setSelectedMonitorId(res.monitor.id)
      toast.success(t`Monitor created`)
      await queryClient.invalidateQueries({ queryKey: ['ai-monitors', workspaceId] })
    },
    onError: (err) => toast.error(t`Could not create monitor`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (monitorId: string) => deleteAiMonitorApi({ workspaceId, monitorId }),
    onSuccess: async () => {
      setSelectedMonitorId(null)
      toast.success(t`Monitor deleted`)
      await queryClient.invalidateQueries({ queryKey: ['ai-monitors', workspaceId] })
    },
    onError: (err) => toast.error(t`Delete failed`, err.message)
  })

  const backfillMutation = useMutation({
    mutationFn: (monitorId: string) => backfillAiMonitorApi({ workspaceId, monitorId }),
    onSuccess: async (res) => {
      toast.success(
        t({
          message: `Backfill complete: ${res.matched} matched out of ${res.evaluated}`,
          comment: 'Toast summarizing monitor backfill matches and evaluated conversations'
        })
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ai-monitors', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['ai-monitor-matches', workspaceId] })
      ])
    },
    onError: (err) => toast.error(t`Backfill failed`, err.message)
  })

  function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (!name.trim() || !descriptionPrompt.trim()) return
    createMutation.mutate()
  }

  const trends = matchesQuery.data?.trends ?? []
  const matches = matchesQuery.data?.matches ?? []
  const maxTrendCount = Math.max(1, ...trends.map((point) => point.count))

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>
            <Trans>Create Semantic Monitor</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>
              Detect recurring product bugs, churn signals, or compliance topics across live and
              recent conversations in plain English.
            </Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-3">
            <div>
              <Label>
                <Trans>Monitor title</Trans>
              </Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t({
                  message: 'Checkout Timeout Spike',
                  comment: 'Example semantic monitor title placeholder'
                })}
              />
            </div>
            <div>
              <Label>
                <Trans>Match criteria (positive prompt)</Trans>
              </Label>
              <Textarea
                value={descriptionPrompt}
                onChange={(e) => setDescriptionPrompt(e.target.value)}
                className="min-h-10"
                placeholder={t`Customer reports payment checkout hanging or 504 errors...`}
              />
            </div>
            <div>
              <Label>
                <Trans>Exclude rule (optional)</Trans>
              </Label>
              <Textarea
                value={excludePrompt}
                onChange={(e) => setExcludePrompt(e.target.value)}
                className="min-h-10"
                placeholder={t`Ignore declined card or CVV errors`}
              />
            </div>
            <div className="md:col-span-3">
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                {createMutation.isPending ? (
                  <Trans comment="Submit button loading state while creating a semantic monitor">
                    Creating...
                  </Trans>
                ) : (
                  <Trans>Create Monitor</Trans>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>
              <Trans>Active Monitors</Trans>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {monitors.length === 0 ? (
              <p className="type-caption text-muted-foreground">
                <Trans>No monitors created yet.</Trans>
              </p>
            ) : (
              monitors.map((m) => (
                <div
                  key={m.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                    activeMonitorId === m.id
                      ? 'border-primary/50 bg-primary-subtle/40'
                      : 'border-border/80 bg-background/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedMonitorId(m.id)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <p className="truncate text-xs font-semibold text-foreground">{m.name}</p>
                    <p className="mt-0.5 truncate type-caption text-muted-foreground">
                      {m.descriptionPrompt}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <Badge pill tone="info">
                        <Plural
                          value={m.matchCount ?? 0}
                          one="# match"
                          other="# matches"
                          comment="Count of conversations matched by a semantic monitor"
                        />
                      </Badge>
                    </div>
                  </button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t({
                      message: `Delete ${m.name}`,
                      comment: 'Aria label for button that deletes a semantic monitor'
                    })}
                    onClick={() => deleteMutation.mutate(m.id)}
                  >
                    <Trash2 className="h-3 w-3 text-destructive" />
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{matchesQuery.data?.monitor.name ?? t`Monitor Drill-Down`}</CardTitle>
                <CardDescription>
                  {matchesQuery.data?.monitor.descriptionPrompt ??
                    t`Select a monitor to view trend spikes and matched conversations.`}
                </CardDescription>
              </div>
              {activeMonitorId ? (
                <div className="flex items-center gap-2">
                  <Select
                    size="sm"
                    aria-label={t`Trend granularity`}
                    value={granularity}
                    onChange={(e) => setGranularity(e.target.value as 'day' | 'hour')}
                    className="min-w-24"
                  >
                    <option value="day">
                      {t({ message: 'Daily', comment: 'Chart granularity option' })}
                    </option>
                    <option value="hour">
                      {t({ message: 'Hourly', comment: 'Chart granularity option' })}
                    </option>
                  </Select>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={backfillMutation.isPending}
                    onClick={() => backfillMutation.mutate(activeMonitorId)}
                  >
                    <RefreshCw className="h-3 w-3" />
                    {backfillMutation.isPending ? (
                      <Trans comment="Loading state while backfilling monitor matches">
                        Backfilling...
                      </Trans>
                    ) : (
                      <Trans comment="Button that runs a 7-day backfill for a semantic monitor">
                        Backfill 7d
                      </Trans>
                    )}
                  </Button>
                </div>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {trends.length > 0 ? (
              <div className="rounded-xl border border-border/80 bg-background/60 p-3">
                <p className="mb-2 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Trend Volume</Trans>
                </p>
                <div className="flex h-24 items-end gap-1.5">
                  {trends.map((point) => (
                    <div key={point.bucket} className="flex flex-1 flex-col items-center gap-1">
                      <div
                        className="w-full rounded-t bg-primary/80"
                        style={{
                          height: `${Math.max(8, Math.round((point.count / maxTrendCount) * 72))}px`
                        }}
                        title={`${point.bucket}: ${point.count}`}
                      />
                      <span className="truncate font-mono type-micro text-subtle-foreground">
                        {point.bucket.slice(-5)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {matches.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-4 w-4" />}
                title={t`No matched conversations yet`}
                description={t`Run a 7-day backfill or wait for new inbound messages matching this monitor.`}
              />
            ) : (
              <div className="space-y-2" data-testid="monitor-matches-list">
                {matches.map((match) => (
                  <div
                    key={match.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/70 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {match.conversationSubject || match.contactName || match.conversationId}
                        </span>
                        <Badge pill tone="neutral">
                          {Math.round(match.confidence * 100)}%
                        </Badge>
                      </div>
                      {match.rationale ? (
                        <p className="mt-1 type-caption text-muted-foreground">{match.rationale}</p>
                      ) : null}
                    </div>
                    <Link
                      to="/inbox/$view/{-$conversationId}"
                      params={{ view: 'all_open', conversationId: match.conversationId }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-primary-text hover:bg-accent"
                      data-testid="monitor-drilldown-link"
                    >
                      <Trans comment="Link that opens the matched conversation in the inbox">
                        Open
                      </Trans>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
