import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { WorkflowRecordDto } from '@subiza/shared'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  CalendarClock,
  Clock,
  Copy,
  GitBranch,
  MessageSquare,
  Trash2,
  Users,
  Workflow
} from 'lucide-react'
import { useState } from 'react'
import { stringify as stringifyYaml } from 'yaml'
import { AssignmentPoliciesTab } from '@/components/settings/automation/assignment-policies-tab'
import { BusinessHoursTab } from '@/components/settings/automation/business-hours-tab'
import { MacrosTab } from '@/components/settings/automation/macros-tab'
import { SlaPoliciesTab } from '@/components/settings/automation/sla-policies-tab'
import { WorkflowRunsTab } from '@/components/settings/automation/workflow-runs-tab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { WorkflowBuilder } from '@/components/workflows/workflow-builder'
import { useAsyncData } from '@/hooks/use-async-data'
import {
  deleteWorkflow,
  fetchAutomationData,
  fetchWorkspaceDetail,
  fetchWorkspaceLabels,
  fetchWorkspaceMembers,
  saveWorkflow,
  updateWorkflow
} from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

interface PanelProps {
  workspaceId: string
}

export function WorkflowsPanel({ workspaceId }: PanelProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { teams } = useWorkspace()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canWorkflows = hasFeature('workflows')
  const { data, error, reload } = useAsyncData(
    () => fetchAutomationData(workspaceId),
    [workspaceId]
  )

  const membersQuery = useQuery({
    queryKey: ['members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const labelsQuery = useQuery({
    queryKey: ['workspace-labels', workspaceId],
    queryFn: () => fetchWorkspaceLabels(workspaceId),
    enabled: Boolean(workspaceId)
  })
  const workspaceDetailQuery = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => fetchWorkspaceDetail(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null)
  const [togglingWorkflowId, setTogglingWorkflowId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const workflows = data?.workflows ?? []
  const macros = data?.macros ?? []
  const slaPolicies = data?.slaPolicies ?? []
  const runs = data?.runs ?? []
  const members = membersQuery.data?.members ?? []
  const labels = labelsQuery.data?.labels ?? []
  const workspaceBusinessHours = workspaceDetailQuery.data?.workspace?.businessHours ?? null

  async function refreshAll() {
    await reload()
    // Keep inbox composer's macro cache fresh whenever macros change here.
    void queryClient.invalidateQueries({ queryKey: ['macros', workspaceId] })
  }

  async function handleToggleWorkflow(workflow: WorkflowRecordDto, nextEnabled: boolean) {
    setTogglingWorkflowId(workflow.id)
    try {
      await updateWorkflow(workspaceId, workflow.id, {
        definition: { ...workflow.definition, enabled: nextEnabled },
        enabled: nextEnabled
      })
      toast.success(nextEnabled ? t`Workflow enabled` : t`Workflow paused`, workflow.name)
      await reload()
    } catch (err) {
      toast.error(t`Failed to update workflow`, err instanceof Error ? err.message : String(err))
    } finally {
      setTogglingWorkflowId(null)
    }
  }

  async function handleDuplicateWorkflow(workflow: WorkflowRecordDto) {
    try {
      const cloned = {
        ...workflow.definition,
        name: `${workflow.name} (Copy)`,
        enabled: false
      }
      const yaml = stringifyYaml(cloned, { indent: 2, lineWidth: 100 })
      const res = await saveWorkflow(workspaceId, yaml)
      toast.success(t`Workflow duplicated`, cloned.name)
      await reload()
      if (res.workflow?.id) setSelectedWorkflowId(res.workflow.id)
    } catch (err) {
      toast.error(t`Failed to duplicate workflow`, err instanceof Error ? err.message : String(err))
    }
  }

  async function handleDeleteWorkflow(workflow: WorkflowRecordDto) {
    try {
      await deleteWorkflow(workspaceId, workflow.id)
      if (selectedWorkflowId === workflow.id) setSelectedWorkflowId(null)
      setConfirmDeleteId(null)
      toast.info(t`Workflow deleted`, workflow.name)
      await reload()
    } catch (err) {
      toast.error(t`Failed to delete workflow`, err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Workflows, SLA & Macros`}
        description={t`Visual & YAML automation engine with live dry-run simulation, SLA targets, canned macros, and smart routing.`}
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
              <Trans>Workflows</Trans>
              {workflows.length > 0 ? (
                <span className="ml-1 font-mono text-[10px] opacity-70">{workflows.length}</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="macros" icon={<MessageSquare className="h-3.5 w-3.5" />}>
              <Trans>Macros</Trans>
              {macros.length > 0 ? (
                <span className="ml-1 font-mono text-[10px] opacity-70">{macros.length}</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="sla" icon={<Clock className="h-3.5 w-3.5" />}>
              <Trans>SLA Policies</Trans>
              {slaPolicies.length > 0 ? (
                <span className="ml-1 font-mono text-[10px] opacity-70">{slaPolicies.length}</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="assignment" icon={<Users className="h-3.5 w-3.5" />}>
              <Trans>Assignment</Trans>
            </TabsTrigger>
            <TabsTrigger value="hours" icon={<CalendarClock className="h-3.5 w-3.5" />}>
              <Trans>Business Hours &amp; OOO</Trans>
            </TabsTrigger>
            <TabsTrigger value="runs" icon={<Activity className="h-3.5 w-3.5" />}>
              <Trans>Execution History</Trans>
              {runs.length > 0 ? (
                <span className="ml-1 font-mono text-[10px] opacity-70">{runs.length}</span>
              ) : null}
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
              <div className="grid gap-5 xl:grid-cols-[1.4fr_0.6fr]">
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <Trans>Workflow Builder</Trans>
                    </CardTitle>
                    <CardDescription>
                      <Trans>
                        Build visual rules with real workspace pickers, test with the dry-run
                        simulator, or switch to exact YAML round-trip editing.
                      </Trans>
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <WorkflowBuilder
                      workspaceId={workspaceId}
                      workflows={workflows}
                      selectedWorkflowId={selectedWorkflowId}
                      onSelectWorkflow={setSelectedWorkflowId}
                      members={members}
                      teams={teams}
                      macros={macros}
                      labels={labels}
                      onSaved={() => void refreshAll()}
                    />
                  </CardContent>
                </Card>

                <Card className="h-fit">
                  <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <div>
                      <CardTitle>
                        <Trans>Saved Workflows</Trans>
                      </CardTitle>
                      <CardDescription>
                        <Trans>Click a workflow to edit or toggle it live.</Trans>
                      </CardDescription>
                    </div>
                    <Badge pill>{workflows.length}</Badge>
                  </CardHeader>
                  <CardContent>
                    {workflows.length > 0 ? (
                      <div className="space-y-2.5">
                        {workflows.map((workflow) => {
                          const isSelected = selectedWorkflowId === workflow.id
                          const isConfirming = confirmDeleteId === workflow.id
                          const actionCount =
                            workflow.definition.actions.length +
                            workflow.definition.branches.reduce(
                              (sum, b) => sum + b.actions.length,
                              0
                            )

                          return (
                            <div
                              key={workflow.id}
                              className={`rounded-xl border p-3 text-xs space-y-2 transition-colors ${
                                isSelected
                                  ? 'border-primary/60 bg-primary-subtle/20'
                                  : 'border-border/80 bg-background/60 hover:border-border'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedWorkflowId(workflow.id)}
                                  className="min-w-0 flex-1 cursor-pointer text-left"
                                >
                                  <p className="truncate font-semibold text-foreground hover:text-primary-text">
                                    {workflow.name}
                                  </p>
                                  <p className="mt-0.5 font-mono text-[10px] text-subtle-foreground">
                                    v{workflow.version} · {workflow.triggerType}
                                  </p>
                                </button>
                                <Switch
                                  aria-label={t({
                                    message: `Toggle ${workflow.name}`,
                                    comment: 'Accessible label for workflow enable/disable switch'
                                  })}
                                  checked={workflow.enabled}
                                  disabled={togglingWorkflowId === workflow.id}
                                  onCheckedChange={(checked) =>
                                    void handleToggleWorkflow(workflow, checked)
                                  }
                                />
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge dot pill tone={workflow.enabled ? 'success' : 'neutral'}>
                                    {workflow.enabled ? (
                                      <Trans comment="Workflow status badge">Active</Trans>
                                    ) : (
                                      <Trans comment="Workflow status badge">Paused</Trans>
                                    )}
                                  </Badge>
                                  <Badge pill>
                                    <Plural
                                      value={actionCount}
                                      one="# action"
                                      other="# actions"
                                      comment="Count of actions in a saved workflow card"
                                    />
                                  </Badge>
                                  {workflow.definition.branches.length > 0 ? (
                                    <Badge pill tone="info">
                                      <GitBranch className="h-2.5 w-2.5" />
                                      <Plural
                                        value={workflow.definition.branches.length}
                                        one="# branch"
                                        other="# branches"
                                        comment="Count of conditional branches in a saved workflow"
                                      />
                                    </Badge>
                                  ) : null}
                                </div>

                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={t({
                                      message: `Duplicate ${workflow.name}`,
                                      comment: 'Accessible label for workflow duplicate button'
                                    })}
                                    title={t`Duplicate workflow`}
                                    className="h-6 w-6 text-subtle-foreground hover:text-foreground"
                                    onClick={() => void handleDuplicateWorkflow(workflow)}
                                  >
                                    <Copy className="h-3 w-3" />
                                  </Button>
                                  {isConfirming ? (
                                    <>
                                      <Button
                                        type="button"
                                        variant="destructive"
                                        size="xs"
                                        onClick={() => void handleDeleteWorkflow(workflow)}
                                      >
                                        <Trans comment="Confirm deleting workflow">Delete</Trans>
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="xs"
                                        onClick={() => setConfirmDeleteId(null)}
                                      >
                                        <Trans comment="Cancel deleting workflow">Cancel</Trans>
                                      </Button>
                                    </>
                                  ) : (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      aria-label={t({
                                        message: `Delete ${workflow.name}`,
                                        comment: 'Accessible label for workflow delete button'
                                      })}
                                      className="h-6 w-6 text-subtle-foreground hover:text-destructive"
                                      onClick={() => setConfirmDeleteId(workflow.id)}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <EmptyState
                        icon={<Workflow className="h-4 w-4" />}
                        title={t`No workflows saved`}
                        description={t`Pick a starter template or build your first trigger-to-action workflow on the left.`}
                        className="py-6"
                      />
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          <TabsContent value="macros">
            <MacrosTab
              workspaceId={workspaceId}
              macros={macros}
              members={members}
              teams={teams}
              labels={labels}
              onChanged={refreshAll}
            />
          </TabsContent>

          <TabsContent value="sla">
            {entitlements && isCloud && !canWorkflows ? (
              <PlanGateCard
                title={t`SLA policies require Growth or higher`}
                description={t`Track first-response and resolution SLAs with business hours and live inbox breach indicators on Growth, Scale, or Enterprise.`}
                requiredPlan={t`Growth+`}
              />
            ) : (
              <SlaPoliciesTab
                workspaceId={workspaceId}
                policies={slaPolicies}
                workspaceBusinessHours={workspaceBusinessHours}
                onChanged={refreshAll}
              />
            )}
          </TabsContent>

          <TabsContent value="assignment">
            <AssignmentPoliciesTab workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="hours">
            <BusinessHoursTab workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="runs">
            <WorkflowRunsTab runs={runs} onRefresh={() => void reload()} />
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
