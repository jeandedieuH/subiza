import { useQuery } from '@tanstack/react-query'
import { Download, FileText, Search } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { fetchAdminAuditLogs } from '@/lib/admin-api'

export function AuditLogsPage() {
  const [search, setSearch] = useState('')
  const [targetType, setTargetType] = useState('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['admin-audit-logs', search, targetType],
    queryFn: () =>
      fetchAdminAuditLogs({
        search: search.trim() || undefined,
        targetType,
        limit: 150
      })
  })

  const logs = query.data?.logs ?? []

  function exportJson() {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `subiza-platform-audit-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <PageShell>
      <PageHeader
        title="Platform Audit Logs"
        description="Immutable record of AI model changes, key rotations, workspace interventions, and role changes."
        actions={
          <Button size="sm" variant="secondary" onClick={exportJson} disabled={logs.length === 0}>
            <Download className="h-3.5 w-3.5" /> Export JSON
          </Button>
        }
      />

      <PageContent maxWidth="xl">
        <Card>
          <CardHeader>
            <CardTitle>Operator Activity</CardTitle>
            <CardDescription>
              Click any entry to inspect before/after configuration diffs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search action, target ID, or reason..."
                  className="pl-8"
                />
              </div>
              <Select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value)}
                className="w-52"
              >
                <option value="all">All target types</option>
                <option value="platform_ai_provider">AI Provider</option>
                <option value="platform_ai_model">AI Model</option>
                <option value="platform_routing_profile">Routing Profile</option>
                <option value="workspace">Workspace</option>
                <option value="user">User</option>
                <option value="platform_setting">Platform Setting</option>
              </Select>
            </div>

            {logs.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-4 w-4" />}
                title="No audit events found"
                description="Administrative mutations will appear here automatically."
              />
            ) : (
              <div className="space-y-2">
                {logs.map((log) => {
                  const isOpen = expandedId === log.id
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-border/80 bg-background/60 p-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : log.id)}
                        className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge pill tone="accent">
                            {log.action}
                          </Badge>
                          <span className="font-mono text-foreground">{log.targetId}</span>
                          {log.reason ? (
                            <span className="text-muted-foreground">
                              — &ldquo;{log.reason}&rdquo;
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <span>{log.actorEmail ?? 'system'}</span>
                          <span className="font-mono type-micro">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                      </button>

                      {isOpen ? (
                        <div className="mt-3 grid gap-3 border-t border-border/70 pt-3 md:grid-cols-2">
                          <div>
                            <p className="mb-1 type-micro uppercase text-subtle-foreground">
                              Before
                            </p>
                            <pre className="max-h-48 overflow-auto rounded-lg border border-border/70 bg-muted/60 p-2.5 font-mono type-micro">
                              {JSON.stringify(log.before, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <p className="mb-1 type-micro uppercase text-subtle-foreground">
                              After
                            </p>
                            <pre className="max-h-48 overflow-auto rounded-lg border border-border/70 bg-muted/60 p-2.5 font-mono type-micro">
                              {JSON.stringify(log.after, null, 2)}
                            </pre>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </PageContent>
    </PageShell>
  )
}
