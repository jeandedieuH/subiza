import type {
  AiOverBudgetAction,
  ImpersonationSessionDto,
  PlanTier,
  WorkspaceAiPolicy
} from '@subiza/shared'
import { PLAN_TIER_VALUES, safeHref } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'
import {
  Activity,
  ArrowLeft,
  Ban,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Save,
  ShieldCheck,
  UserCheck
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmReasonDialog } from '@/components/ui/confirm-reason-dialog'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  fetchAdminModels,
  fetchAdminWorkspaceDetail,
  revokeImpersonation,
  startWorkspaceImpersonation,
  triggerWorkspaceReindex,
  triggerWorkspaceRollup,
  updateAdminWorkspace
} from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function WorkspaceDetailPage() {
  const { workspaceId } = useParams({ from: '/workspaces/$workspaceId' })
  const queryClient = useQueryClient()

  const detailQuery = useQuery({
    queryKey: ['admin-workspace', workspaceId],
    queryFn: () => fetchAdminWorkspaceDetail(workspaceId)
  })
  const modelsQuery = useQuery({
    queryKey: ['admin-models'],
    queryFn: fetchAdminModels
  })

  const ws = detailQuery.data?.workspace

  const [planTier, setPlanTier] = useState<PlanTier>('free')
  const [retentionDays, setRetentionDays] = useState(365)
  const [policy, setPolicy] = useState<WorkspaceAiPolicy | null>(null)
  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false)
  const [impersonateDialogOpen, setImpersonateDialogOpen] = useState(false)
  const [activeImpersonation, setActiveImpersonation] = useState<ImpersonationSessionDto | null>(
    null
  )

  useEffect(() => {
    if (!ws) return
    setPlanTier(ws.planTier as PlanTier)
    setRetentionDays(ws.retentionDays)
    setPolicy(structuredClone(ws.aiPolicy))
  }, [ws])

  const updateMutation = useMutation({
    mutationFn: (payload: Parameters<typeof updateAdminWorkspace>[0]['data']) =>
      updateAdminWorkspace({ workspaceId, data: payload }),
    onSuccess: async () => {
      toast.success('Workspace updated')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-workspace', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-workspaces'] })
      ])
    },
    onError: (err) => toast.error('Failed to update workspace', err.message)
  })

  const rollupMutation = useMutation({
    mutationFn: () => triggerWorkspaceRollup(workspaceId),
    onSuccess: () => toast.success('Analytics rollup completed'),
    onError: (err) => toast.error('Rollup failed', err.message)
  })

  const reindexMutation = useMutation({
    mutationFn: () => triggerWorkspaceReindex(workspaceId),
    onSuccess: () => toast.success('KB reindex job queued'),
    onError: (err) => toast.error('Reindex failed', err.message)
  })

  const impersonateMutation = useMutation({
    mutationFn: (reason: string) =>
      startWorkspaceImpersonation({ workspaceId, reason, readOnly: true }),
    onSuccess: (res) => {
      setActiveImpersonation(res.session)
      toast.success('Audited support session started')
    },
    onError: (err) => toast.error('Impersonation failed', err.message)
  })

  const chatModels = (modelsQuery.data?.models ?? []).filter((m) => m.kind === 'chat')
  const embedModels = (modelsQuery.data?.models ?? []).filter((m) => m.kind === 'embedding')

  return (
    <PageShell>
      <PageHeader
        title={ws ? ws.name : 'Workspace Detail'}
        description={ws ? `/${ws.slug} · ${ws.id}` : 'Loading tenant configuration...'}
        badge={
          ws ? (
            <Badge dot pill tone={ws.status === 'active' ? 'success' : 'destructive'}>
              {ws.status}
            </Badge>
          ) : null
        }
        actions={
          <div className="flex items-center gap-2">
            <Link to="/workspaces">
              <Button variant="ghost" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </Button>
            </Link>
            {ws ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setImpersonateDialogOpen(true)}
                >
                  <UserCheck className="h-3.5 w-3.5" /> Support Session
                </Button>
                <Button
                  variant={ws.status === 'active' ? 'destructive' : 'primary'}
                  size="sm"
                  onClick={() => setSuspendDialogOpen(true)}
                >
                  {ws.status === 'active' ? (
                    <>
                      <Ban className="h-3.5 w-3.5" /> Suspend
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Restore
                    </>
                  )}
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <PageContent maxWidth="xl">
        {ws && policy ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Plan Tier" value={ws.planTier.toUpperCase()} accent />
              <StatCard
                label="MTD AI Spend"
                value={`$${ws.mtdAiSpendUsd.toFixed(4)}`}
                detail={`${ws.mtdTokens.toLocaleString()} tokens`}
              />
              <StatCard
                label="Conversations (30d)"
                value={ws.conversations30d.toLocaleString()}
                detail={`${ws.memberCount} members`}
              />
              <StatCard
                label="Knowledge Base"
                value={`${ws.kbStats.articlesCount} articles`}
                detail={`${ws.kbStats.chunksCount.toLocaleString()} indexed chunks`}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Plan &amp; Tenant Controls</CardTitle>
                  <CardDescription>
                    Update subscription tier, data retention, and trigger operational maintenance.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Plan Tier</Label>
                      <Select
                        value={planTier}
                        onChange={(e) => setPlanTier(e.target.value as PlanTier)}
                      >
                        {PLAN_TIER_VALUES.map((tier) => (
                          <option key={tier} value={tier}>
                            {tier}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Data Retention (days)</Label>
                      <Input
                        type="number"
                        min={30}
                        max={3650}
                        value={retentionDays}
                        onChange={(e) => setRetentionDays(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Button
                      size="sm"
                      onClick={() => updateMutation.mutate({ planTier, retentionDays })}
                      disabled={updateMutation.isPending}
                    >
                      <Save className="h-3.5 w-3.5" /> Save Plan &amp; Retention
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => rollupMutation.mutate()}
                      disabled={rollupMutation.isPending}
                    >
                      <Activity className="h-3.5 w-3.5" /> Run Analytics Rollup
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => reindexMutation.mutate()}
                      disabled={reindexMutation.isPending}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Reindex KB
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle>AI Overrides &amp; Enterprise BYOK</CardTitle>
                      <CardDescription>
                        Override inherited plan models, adjust budgets, or allow customer BYOK keys.
                      </CardDescription>
                    </div>
                    <ShieldCheck className="h-4 w-4 text-primary-text" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium text-foreground">
                          Enterprise BYOK Opt-in
                        </p>
                        <p className="type-micro text-muted-foreground">
                          Allow workspace to supply own keys
                        </p>
                      </div>
                      <Switch
                        checked={policy.allowByokOverride ?? ws.planTier !== 'free'}
                        onCheckedChange={(checked) =>
                          setPolicy({ ...policy, allowByokOverride: checked })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-3 py-2.5">
                      <div>
                        <p className="text-xs font-medium text-foreground">Pause Workspace AI</p>
                        <p className="type-micro text-muted-foreground">
                          Disable AI for this tenant only
                        </p>
                      </div>
                      <Switch
                        checked={policy.aiPaused}
                        onCheckedChange={(checked) => setPolicy({ ...policy, aiPaused: checked })}
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Router Model Override</Label>
                      <Select
                        value={policy.routerModelOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({ ...policy, routerModelOverride: e.target.value || null })
                        }
                      >
                        <option value="">Inherit ({ws.effectiveModels.router})</option>
                        {chatModels.map((m) => (
                          <option key={m.id} value={m.modelRef}>
                            {m.displayName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Support Agent Override</Label>
                      <Select
                        value={policy.agentModelOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({ ...policy, agentModelOverride: e.target.value || null })
                        }
                      >
                        <option value="">Inherit ({ws.effectiveModels.supportAgent})</option>
                        {chatModels.map((m) => (
                          <option key={m.id} value={m.modelRef}>
                            {m.displayName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Copilot Model Override</Label>
                      <Select
                        value={policy.copilotModelOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({ ...policy, copilotModelOverride: e.target.value || null })
                        }
                      >
                        <option value="">Inherit ({ws.effectiveModels.copilot})</option>
                        {chatModels.map((m) => (
                          <option key={m.id} value={m.modelRef}>
                            {m.displayName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Embedding Model Override</Label>
                      <Select
                        value={policy.embeddingModelOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({ ...policy, embeddingModelOverride: e.target.value || null })
                        }
                      >
                        <option value="">Inherit ({ws.effectiveModels.embedding ?? 'none'})</option>
                        {embedModels.map((m) => (
                          <option key={m.id} value={m.modelRef}>
                            {m.displayName}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Monthly Budget Override (USD)</Label>
                      <Input
                        type="number"
                        value={policy.monthlyBudgetUsdOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({
                            ...policy,
                            monthlyBudgetUsdOverride:
                              e.target.value === '' ? null : Number(e.target.value)
                          })
                        }
                        placeholder="Inherit from plan"
                      />
                    </div>
                    <div>
                      <Label>Over-Budget Action Override</Label>
                      <Select
                        value={policy.overBudgetActionOverride ?? ''}
                        onChange={(e) =>
                          setPolicy({
                            ...policy,
                            overBudgetActionOverride: (e.target.value as AiOverBudgetAction) || null
                          })
                        }
                      >
                        <option value="">Inherit from plan</option>
                        <option value="warn_only">warn_only</option>
                        <option value="downgrade_model">downgrade_model</option>
                        <option value="copilot_only">copilot_only</option>
                        <option value="pause_ai">pause_ai</option>
                      </Select>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    onClick={() => updateMutation.mutate({ aiPolicy: policy })}
                    disabled={updateMutation.isPending}
                  >
                    <Save className="h-3.5 w-3.5" /> Save AI Policy
                  </Button>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Members ({ws.members.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">User</th>
                          <th className="px-3 py-2 font-medium">Role</th>
                          <th className="px-3 py-2 font-medium">Presence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {ws.members.map((m) => (
                          <tr key={m.userId}>
                            <td className="px-3 py-2">
                              <p className="font-medium text-foreground">{m.name}</p>
                              <p className="font-mono type-micro text-muted-foreground">
                                {m.email}
                              </p>
                            </td>
                            <td className="px-3 py-2">
                              <Badge pill>{m.role}</Badge>
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{m.presenceStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Connected Channels ({ws.channels.length})</CardTitle>
                </CardHeader>
                <CardContent>
                  {ws.channels.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No external channels configured.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {ws.channels.map((ch) => (
                        <div
                          key={ch.id}
                          className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-medium text-foreground">{ch.name}</p>
                            <p className="font-mono type-micro text-muted-foreground">
                              {ch.provider}
                            </p>
                            {ch.lastError ? (
                              <p className="mt-1 text-destructive">{ch.lastError}</p>
                            ) : null}
                          </div>
                          <Badge dot pill tone={ch.status === 'error' ? 'destructive' : 'success'}>
                            {ch.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        ) : null}
      </PageContent>

      {ws ? (
        <>
          <ConfirmReasonDialog
            open={suspendDialogOpen}
            onClose={() => setSuspendDialogOpen(false)}
            onConfirm={(reason) =>
              updateMutation.mutate({
                status: ws.status === 'active' ? 'suspended' : 'active',
                suspendedReason: ws.status === 'active' ? reason : null,
                reason
              })
            }
            title={ws.status === 'active' ? `Suspend ${ws.name}?` : `Restore ${ws.name}?`}
            description={
              ws.status === 'active'
                ? 'Suspending blocks AI execution and flags the tenant across admin controls.'
                : 'Restoring re-enables standard workspace operation.'
            }
            confirmLabel={ws.status === 'active' ? 'Suspend Workspace' : 'Restore Workspace'}
            tone={ws.status === 'active' ? 'destructive' : 'primary'}
            isPending={updateMutation.isPending}
          />

          <ConfirmReasonDialog
            open={impersonateDialogOpen}
            onClose={() => setImpersonateDialogOpen(false)}
            onConfirm={(reason) => impersonateMutation.mutate(reason)}
            title={`Start Support Session for ${ws.name}`}
            description="Creates a time-boxed (30 min) read-only impersonation session recorded in the immutable platform audit log."
            confirmLabel="Generate Support Link"
            tone="primary"
            isPending={impersonateMutation.isPending}
          />
        </>
      ) : null}

      <Dialog
        open={activeImpersonation !== null}
        onClose={() => setActiveImpersonation(null)}
        title="Audited Support Session Ready"
        description="Expires in 30 minutes. Every action is attributed to your operator account."
      >
        {activeImpersonation ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-border/80 bg-muted/50 p-3 font-mono break-all">
              {activeImpersonation.launchUrl}
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button
                size="sm"
                variant="destructive"
                onClick={async () => {
                  try {
                    await revokeImpersonation(activeImpersonation.id)
                    setActiveImpersonation(null)
                    toast.success('Support session revoked')
                  } catch (error) {
                    toast.error(
                      'Failed to revoke support session',
                      error instanceof Error ? error.message : 'Request failed'
                    )
                  }
                }}
              >
                Revoke Session
              </Button>
              <a
                href={safeHref(activeImpersonation.launchUrl) ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:bg-primary-hover"
              >
                Open Workspace <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        ) : null}
      </Dialog>
    </PageShell>
  )
}
