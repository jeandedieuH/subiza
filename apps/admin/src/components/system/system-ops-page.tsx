import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Database, RefreshCw, RotateCcw, Server, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { cancelAdminJob, fetchAdminSystemHealth, retryAdminJob } from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function SystemOpsPage() {
  const queryClient = useQueryClient()
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null)

  const healthQuery = useQuery({
    queryKey: ['admin-system-health'],
    queryFn: fetchAdminSystemHealth,
    refetchInterval: 15_000
  })

  const retryMutation = useMutation({
    mutationFn: retryAdminJob,
    onSuccess: async () => {
      toast.success('Job scheduled for retry')
      await queryClient.invalidateQueries({ queryKey: ['admin-system-health'] })
    },
    onError: (err) => toast.error('Retry failed', err.message)
  })

  const cancelMutation = useMutation({
    mutationFn: cancelAdminJob,
    onSuccess: async () => {
      toast.success('Job cancelled')
      await queryClient.invalidateQueries({ queryKey: ['admin-system-health'] })
    },
    onError: (err) => toast.error('Cancel failed', err.message)
  })

  const data = healthQuery.data

  return (
    <PageShell>
      <PageHeader
        title="System Operations"
        description="Live Postgres health, pg-boss worker queues, failed job recovery, and failing channel/KB syncs."
        actions={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void healthQuery.refetch()}
            disabled={healthQuery.isFetching}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      <PageContent maxWidth="xl">
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="PostgreSQL"
                value={data.database.ok ? 'Connected' : 'Degraded'}
                detail={`${data.database.latencyMs}ms ping`}
                icon={<Database className="h-4 w-4 text-primary-text" />}
                accent={data.database.ok}
              />
              <StatCard
                label="PubSub / Storage"
                value={`${data.runtime.pubsubDriver} / ${data.runtime.storageDriver}`}
                detail={`Mail: ${data.runtime.mailDriver}`}
                icon={<Server className="h-4 w-4" />}
              />
              <StatCard
                label="Deployment Mode"
                value={data.runtime.deploymentMode.toUpperCase()}
                detail={`Uptime: ${Math.floor(data.runtime.uptimeSeconds / 60)}m`}
              />
              <StatCard
                label="Failed Jobs"
                value={String(data.failedJobs.length)}
                detail={`${data.failingSyncs.channels.length + data.failingSyncs.kbSources.length} failing syncs`}
                icon={<Activity className="h-4 w-4" />}
              />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>pg-boss Queues</CardTitle>
                <CardDescription>Live queue depth across background worker tasks.</CardDescription>
              </CardHeader>
              <CardContent>
                {data.queues.length === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-4 w-4" />}
                    title="No pg-boss queues initialized"
                    description="Queues appear once worker jobs are enqueued."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Queue Name</th>
                          <th className="px-3.5 py-2.5 font-medium">Queued</th>
                          <th className="px-3.5 py-2.5 font-medium">Active</th>
                          <th className="px-3.5 py-2.5 font-medium">Failed</th>
                          <th className="px-3.5 py-2.5 font-medium">Completed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {data.queues.map((q) => (
                          <tr key={q.name}>
                            <td className="px-3.5 py-2.5 font-mono">{q.name}</td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums">{q.created}</td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums">{q.active}</td>
                            <td className="px-3.5 py-2.5">
                              <Badge pill tone={q.failed > 0 ? 'destructive' : 'neutral'}>
                                {q.failed}
                              </Badge>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums">{q.completed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Failed Jobs Inspector</CardTitle>
                <CardDescription>Inspect payloads and retry or cancel dead jobs.</CardDescription>
              </CardHeader>
              <CardContent>
                {data.failedJobs.length === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-4 w-4 text-success" />}
                    title="Zero failed jobs"
                    description="All background workers are running cleanly."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {data.failedJobs.map((job) => (
                      <div
                        key={job.id}
                        className="rounded-xl border border-border/80 bg-background/60 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-semibold text-foreground">
                              {job.name}
                            </span>
                            <span className="ml-2 font-mono type-micro text-muted-foreground">
                              {job.id} · retries: {job.retryCount}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() =>
                                setExpandedJobId(expandedJobId === job.id ? null : job.id)
                              }
                            >
                              {expandedJobId === job.id ? 'Hide Payload' : 'Inspect'}
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() => retryMutation.mutate(job.id)}
                              disabled={retryMutation.isPending}
                            >
                              <RotateCcw className="h-3 w-3" /> Retry
                            </Button>
                            <Button
                              size="xs"
                              variant="destructive"
                              onClick={() => cancelMutation.mutate(job.id)}
                              disabled={cancelMutation.isPending}
                            >
                              <XCircle className="h-3 w-3" /> Cancel
                            </Button>
                          </div>
                        </div>
                        {expandedJobId === job.id ? (
                          <pre className="mt-2.5 max-h-48 overflow-auto rounded-lg border border-border/80 bg-muted/60 p-2.5 font-mono type-micro">
                            {JSON.stringify({ data: job.data, output: job.output }, null, 2)}
                          </pre>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
