import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { hasMinimumRole, type WorkspaceRole } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, ScrollText, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchWorkspaceAuditLogs } from '@/lib/api'
import { cn } from '@/lib/utils'

const ACTION_FILTERS: ReadonlyArray<{ label: MessageDescriptor; prefix: string }> = [
  {
    label: msg({ message: 'All', comment: 'Audit log filter chip showing all events' }),
    prefix: ''
  },
  {
    label: msg({ message: 'Workspace', comment: 'Audit log filter chip for workspace events' }),
    prefix: 'workspace.'
  },
  {
    label: msg({ message: 'Teams', comment: 'Audit log filter chip for team events' }),
    prefix: 'team.'
  },
  {
    label: msg({ message: 'Invitations', comment: 'Audit log filter chip for invitation events' }),
    prefix: 'workspace.invitation_'
  }
]

function formatMetadata(metadata: Record<string, unknown>): string {
  const entries = Object.entries(metadata)
  if (entries.length === 0) return ''
  return entries
    .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(',') : String(value)}`)
    .join(' · ')
}

export interface AuditLogPanelProps {
  workspaceId: string | null
  currentRole: WorkspaceRole | null
}

export function AuditLogPanel({ workspaceId, currentRole }: AuditLogPanelProps) {
  const { t } = useLingui()
  const [actionPrefix, setActionPrefix] = useState('')
  const isAdmin = currentRole ? hasMinimumRole({ role: currentRole, required: 'admin' }) : false

  const auditQuery = useQuery({
    queryKey: ['workspace-audit-logs', workspaceId, actionPrefix],
    queryFn: () =>
      fetchWorkspaceAuditLogs({
        workspaceId: workspaceId ?? '',
        limit: 100,
        actionPrefix: actionPrefix || undefined
      }),
    enabled: Boolean(workspaceId && isAdmin)
  })

  const entries = auditQuery.data?.entries ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Audit Log`}
        description={t`Immutable security and administrative event trail for this workspace.`}
        badge={
          <Badge pill>
            <Trans>Security Trail</Trans>
          </Badge>
        }
        actions={
          isAdmin ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={auditQuery.isFetching}
              onClick={() => void auditQuery.refetch()}
            >
              <RefreshCw className={cn('h-3 w-3', auditQuery.isFetching && 'animate-spin')} />
              <Trans comment="Button that reloads the audit log">Refresh</Trans>
            </Button>
          ) : null
        }
      />

      <PageContent maxWidth="lg">
        {!isAdmin ? (
          <Card>
            <CardContent className="py-8">
              <EmptyState
                icon={<ShieldAlert className="h-4 w-4" />}
                title={t`Admin permission required`}
                description={t`Only workspace admins and owners can view the workspace audit log.`}
              />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <ScrollText className="h-4 w-4 text-primary-text" />
                    <Trans>Recent Events</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>
                      Showing up to 100 most recent events recorded under workspace RLS.
                    </Trans>
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ACTION_FILTERS.map((filter) => (
                    <button
                      key={filter.prefix || 'all'}
                      type="button"
                      onClick={() => setActionPrefix(filter.prefix)}
                      className={cn(
                        'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                        actionPrefix === filter.prefix
                          ? 'border-primary/50 bg-primary-subtle/60 text-foreground'
                          : 'border-border/80 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                      )}
                    >
                      {t(filter.label)}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {auditQuery.isLoading ? (
                <Skeleton className="h-48 w-full rounded-xl" />
              ) : auditQuery.error ? (
                <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
                  {auditQuery.error.message}
                </div>
              ) : entries.length === 0 ? (
                <EmptyState
                  icon={<ScrollText className="h-4 w-4" />}
                  title={t`No matching audit events`}
                  description={t`Administrative actions like workspace updates, team changes, and invitations will appear here.`}
                />
              ) : (
                <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                  {entries.map((entry) => {
                    const metaSummary = formatMetadata(entry.metadata)
                    return (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge pill tone="accent">
                              {entry.action}
                            </Badge>
                            <span className="font-mono type-micro text-subtle-foreground">
                              {entry.targetType}:{entry.targetId}
                            </span>
                          </div>
                          <p className="text-muted-foreground">
                            {entry.actorName ? (
                              <>
                                <span className="font-medium text-foreground">
                                  {entry.actorName}
                                </span>{' '}
                                {entry.actorEmail ? `(${entry.actorEmail})` : ''}
                              </>
                            ) : (
                              <Trans comment="Audit log actor label for automated system events">
                                System
                              </Trans>
                            )}
                            {metaSummary ? ` · ${metaSummary}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono type-micro text-subtle-foreground">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </PageContent>
    </PageShell>
  )
}
