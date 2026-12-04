import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Building2, Search } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { fetchAdminWorkspaces } from '@/lib/admin-api'
import { cn } from '@/lib/utils'

export function WorkspacesPage() {
  const [search, setSearch] = useState('')
  const [planTier, setPlanTier] = useState('all')
  const [status, setStatus] = useState<'all' | 'active' | 'suspended'>('all')

  const query = useQuery({
    queryKey: ['admin-workspaces', search, planTier, status],
    queryFn: () =>
      fetchAdminWorkspaces({
        search: search.trim() || undefined,
        planTier,
        status,
        limit: 150
      })
  })

  const rows = query.data?.workspaces ?? []

  return (
    <PageShell>
      <PageHeader
        title="Workspaces"
        description="Inspect tenant plans, AI budget utilization, BYOK opt-ins, and suspend or restore workspaces."
        badge={<Badge pill>{rows.length} workspaces</Badge>}
      />

      <PageContent maxWidth="xl">
        <Card>
          <CardHeader>
            <CardTitle>Tenant Directory</CardTitle>
            <CardDescription>
              Filter across all workspaces and click any row to inspect channels, KB stats, and AI
              overrides.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or slug..."
                  className="pl-8"
                />
              </div>
              <Select
                value={planTier}
                onChange={(e) => setPlanTier(e.target.value)}
                className="w-40"
              >
                <option value="all">All plans</option>
                <option value="free">free</option>
                <option value="starter">starter</option>
                <option value="pro">pro</option>
                <option value="enterprise">enterprise</option>
                <option value="oss">oss</option>
              </Select>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'all' | 'active' | 'suspended')}
                className="w-40"
              >
                <option value="all">All statuses</option>
                <option value="active">active</option>
                <option value="suspended">suspended</option>
              </Select>
            </div>

            {rows.length === 0 ? (
              <EmptyState
                icon={<Building2 className="h-4 w-4" />}
                title="No workspaces match filters"
                description="Try clearing search or plan filters."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border/80">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Workspace</th>
                      <th className="px-3.5 py-2.5 font-medium">Plan</th>
                      <th className="px-3.5 py-2.5 font-medium">Status</th>
                      <th className="px-3.5 py-2.5 font-medium">Members</th>
                      <th className="px-3.5 py-2.5 font-medium">Convs (30d)</th>
                      <th className="px-3.5 py-2.5 font-medium">MTD AI Spend</th>
                      <th className="px-3.5 py-2.5 font-medium">AI Mode</th>
                      <th className="px-3.5 py-2.5 text-right font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 bg-background/50">
                    {rows.map((ws) => {
                      const pct =
                        ws.monthlyBudgetUsd && ws.monthlyBudgetUsd > 0
                          ? Math.min(
                              100,
                              Math.round((ws.mtdAiSpendUsd / ws.monthlyBudgetUsd) * 100)
                            )
                          : null
                      return (
                        <tr key={ws.id} className="hover:bg-accent/40">
                          <td className="px-3.5 py-2.5">
                            <Link
                              to="/workspaces/$workspaceId"
                              params={{ workspaceId: ws.id }}
                              className="block font-medium text-foreground hover:text-primary-text"
                            >
                              {ws.name}
                            </Link>
                            <span className="font-mono type-micro text-muted-foreground">
                              /{ws.slug}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge pill tone="accent" className="uppercase">
                              {ws.planTier}
                            </Badge>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge
                              dot
                              pill
                              tone={ws.status === 'active' ? 'success' : 'destructive'}
                            >
                              {ws.status}
                            </Badge>
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums">{ws.memberCount}</td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums">
                            {ws.conversations30d.toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="font-mono tabular-nums">
                              ${ws.mtdAiSpendUsd.toFixed(4)}
                              {ws.monthlyBudgetUsd !== null ? ` / $${ws.monthlyBudgetUsd}` : ''}
                            </div>
                            {pct !== null ? (
                              <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    'h-full rounded-full',
                                    pct >= 100
                                      ? 'bg-destructive'
                                      : pct >= 80
                                        ? 'bg-warning'
                                        : 'bg-primary'
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3.5 py-2.5">
                            {ws.aiPaused ? (
                              <Badge pill tone="destructive">
                                Paused
                              </Badge>
                            ) : ws.allowByokOverride ? (
                              <Badge pill tone="info">
                                BYOK Opt-in
                              </Badge>
                            ) : (
                              <Badge pill tone="success">
                                Managed
                              </Badge>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <Link
                              to="/workspaces/$workspaceId"
                              params={{ workspaceId: ws.id }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary-text hover:underline"
                            >
                              Manage <ArrowRight className="h-3 w-3" />
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </PageContent>
    </PageShell>
  )
}
