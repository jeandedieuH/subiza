/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { SlaPolicyDto } from '@subiza/shared'
import {
  Activity,
  CalendarClock,
  Clock,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
  Workflow
} from 'lucide-react'
import { useState } from 'react'
import { AssignmentPoliciesTab } from '@/components/settings/automation/assignment-policies-tab'
import { BusinessHoursTab } from '@/components/settings/automation/business-hours-tab'
import { MacroBuilderCard } from '@/components/settings/automation/macro-builder-card'
import { SlaPolicyModal } from '@/components/settings/automation/sla-policy-modal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { WorkflowBuilder } from '@/components/workflows/workflow-builder'
import { useAsyncData } from '@/hooks/use-async-data'
import { deleteWorkflow, fetchAutomationData } from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

interface PanelProps {
  workspaceId: string
}

export function WorkflowsPanel({ workspaceId }: PanelProps) {
  const { t } = useLingui()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canWorkflows = hasFeature('workflows')
  const { data, error, reload } = useAsyncData(
    () => fetchAutomationData(workspaceId),
    [workspaceId]
  )
  const [slaModalOpen, setSlaModalOpen] = useState(false)
  const [editingSla, setEditingSla] = useState<SlaPolicyDto | null>(null)

  return (
    <PageShell>
      <PageHeader
        title={t`Workflows, SLA & Macros`}
        description={t`Declarative YAML workflow automation with deterministic branching, SLA policies, and reusable macros.`}
        badge={
          <Badge pill>
            <Trans>Automation Engine</Trans>
          </Badge>
        }
      />

      <PageContent maxWidth="xl">
        {error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <Tabs defaultValue="builder">
          <TabsList>
            <TabsTrigger value="builder" icon={<Workflow className="h-3.5 w-3.5" />}>
              <Trans>Builder &amp; Workflows</Trans>
            </TabsTrigger>
            <TabsTrigger value="macros" icon={<MessageSquare className="h-3.5 w-3.5" />}>
              <Trans>Canned Macros</Trans>
            </TabsTrigger>
            <TabsTrigger value="sla" icon={<Clock className="h-3.5 w-3.5" />}>
              <Trans>SLA Policies</Trans>
            </TabsTrigger>
            <TabsTrigger value="assignment" icon={<Users className="h-3.5 w-3.5" />}>
              <Trans>Assignment Policies</Trans>
            </TabsTrigger>
            <TabsTrigger value="hours" icon={<CalendarClock className="h-3.5 w-3.5" />}>
              <Trans>Business Hours &amp; OOO</Trans>
            </TabsTrigger>
            <TabsTrigger value="runs" icon={<Activity className="h-3.5 w-3.5" />}>
              <Trans>Execution History</Trans>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="builder">
            {entitlements && isCloud && !canWorkflows ? (
              <PlanGateCard
                title={t`Workflow automation requires Growth or higher`}
                description={t`Build trigger-to-action YAML workflows, branching rules, and SLA escalations on Growth, Scale, or Enterprise.`}
                requiredPlan={t`Growth+`}
              />
            ) : (
              <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <Trans>Workflow Builder</Trans>
                    </CardTitle>
                    <CardDescription>
                      <Trans>
                        Visual nodes stay authoritative in memory with exact YAML round-trip
                        editing.
                      </Trans>
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WorkflowBuilder
                      workspaceId={workspaceId}
                      workflows={data?.workflows ?? []}
                      onSaved={() => void reload()}
                    />
                  </CardContent>
                </Card>

                <Card className="h-fit">
                  <CardHeader>
                    <CardTitle>
                      <Trans>Saved Workflows</Trans>
                    </CardTitle>
                    <CardDescription>
                      <Trans>Active and draft automation definitions.</Trans>
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data?.workflows.length ? (
                      <div className="space-y-2.5">
                        {data.workflows.map((workflow: any) => (
                          <div
                            key={workflow.id}
                            className="rounded-xl border border-border/80 bg-background/60 p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">{workflow.name}</span>
                              <div className="flex items-center gap-1.5">
                                <Badge dot pill tone={workflow.enabled ? 'success' : 'neutral'}>
                                  {workflow.triggerType}
                                </Badge>
                                <button
                                  type="button"
                                  aria-label={t`Delete ${workflow.name}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded text-subtle-foreground hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => {
                                    void deleteWorkflow(workspaceId, workflow.id)
                                      .then(() => {
                                        toast.info(t`Workflow deleted`)
                                        void reload()
                                      })
                                      .catch((err) =>
                                        toast.error(
                                          t`Failed to delete workflow`,
                                          err instanceof Error ? err.message : String(err)
                                        )
                                      )
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            <pre className="mt-2 max-h-24 overflow-auto rounded-lg border border-border/60 bg-card p-2 font-mono text-[10px] text-subtle-foreground">
                              {workflow.yamlSource}
                            </pre>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        icon={<Workflow className="h-4 w-4" />}
                        title={t`No workflows saved`}
                        description={t`Build your first trigger-to-action workflow on the left.`}
                        className="py-6"
                      />
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          <TabsContent value="macros">
            <div className="grid gap-5 lg:grid-cols-2">
              <MacroBuilderCard workspaceId={workspaceId} onCreated={reload} />

              <Card>
                <CardHeader>
                  <CardTitle>
                    <Trans>Saved Macros</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>Available workspace response templates.</Trans>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {data?.macros.length ? (
                    <div className="space-y-2.5">
                      {data.macros.map((macro: any) => (
                        <div
                          key={macro.id}
                          className="rounded-xl border border-border/80 bg-background/60 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-foreground">{macro.title}</p>
                            {macro.actions?.length ? (
                              <Badge pill>
                                <Plural
                                  value={macro.actions.length}
                                  one="# action"
                                  other="# actions"
                                  comment="Count of follow-up actions attached to a macro"
                                />
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 text-muted-foreground">{macro.bodyMarkdown}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<MessageSquare className="h-4 w-4" />}
                      title={t`No macros yet`}
                      description={t`Create a canned response template to speed up repetitive replies.`}
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="sla">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    <Trans>SLA Policies</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>
                      Response and resolution targets evaluated with workspace business hours.
                    </Trans>
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingSla(null)
                    setSlaModalOpen(true)
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <Trans>New SLA Policy</Trans>
                </Button>
              </CardHeader>
              <CardContent>
                {data?.slaPolicies.length ? (
                  <div className="space-y-2.5">
                    {data.slaPolicies.map((policy: any) => {
                      const thresholdPct = Math.round(policy.warningThreshold * 100)
                      return (
                        <div
                          key={policy.id}
                          className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-4 py-3 text-xs"
                        >
                          <span className="font-semibold text-foreground">{policy.name}</span>
                          <div className="flex items-center gap-2">
                            <Badge pill tone="warning">
                              <Trans comment="SLA policy warning threshold percentage badge">
                                Warning at {thresholdPct}%
                              </Trans>
                            </Badge>
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => {
                                setEditingSla(policy)
                                setSlaModalOpen(true)
                              }}
                            >
                              <Trans comment="Button that opens the SLA policy edit modal">
                                Edit
                              </Trans>
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon={<ShieldCheck className="h-4 w-4" />}
                    title={t`No custom SLA policies yet`}
                    description={t`The automation engine evaluates matching policies with business hours when conversations are created.`}
                  />
                )}
              </CardContent>
            </Card>
            <SlaPolicyModal
              open={slaModalOpen}
              onClose={() => setSlaModalOpen(false)}
              workspaceId={workspaceId}
              existing={editingSla}
              onSaved={reload}
            />
          </TabsContent>

          <TabsContent value="assignment">
            <AssignmentPoliciesTab workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="hours">
            <BusinessHoursTab workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="runs">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Trans>Execution History</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>Recent deterministic workflow evaluations.</Trans>
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data?.runs.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.runs.map((run: any) => (
                      <div key={run.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                        <Badge
                          pill
                          tone={
                            run.status === 'completed'
                              ? 'success'
                              : run.status === 'skipped'
                                ? 'neutral'
                                : 'destructive'
                          }
                        >
                          {run.status}
                        </Badge>
                        <span className="font-mono text-foreground">{run.triggerType}</span>
                        <span className="truncate text-muted-foreground">
                          {run.error ?? run.actionResults.map((r: any) => r.actionType).join(', ')}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Activity className="h-4 w-4" />}
                    title={t`No workflow runs yet`}
                    description={t`Executions will stream here whenever triggers fire.`}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
