/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
import { Activity, Clock, MessageSquare, Plus, ShieldCheck, Workflow } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { WorkflowBuilder } from '@/components/workflows/workflow-builder'
import { useAsyncData } from '@/hooks/use-async-data'
import { createMacro, fetchAutomationData } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface PanelProps {
  workspaceId: string
}

export function WorkflowsPanel({ workspaceId }: PanelProps) {
  const { data, error, reload } = useAsyncData(
    () => fetchAutomationData(workspaceId),
    [workspaceId]
  )
  const [macroTitle, setMacroTitle] = useState('Acknowledge customer')
  const [macroBody, setMacroBody] = useState(
    'Thanks for reaching out — we are looking into this now.'
  )

  return (
    <PageShell>
      <PageHeader
        title="Workflows, SLA & Macros"
        description="Declarative YAML workflow automation with deterministic branching, SLA policies, and reusable macros."
        badge={<Badge pill>Automation Engine</Badge>}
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
              Builder &amp; Workflows
            </TabsTrigger>
            <TabsTrigger value="macros" icon={<MessageSquare className="h-3.5 w-3.5" />}>
              Canned Macros
            </TabsTrigger>
            <TabsTrigger value="sla" icon={<Clock className="h-3.5 w-3.5" />}>
              SLA Policies
            </TabsTrigger>
            <TabsTrigger value="runs" icon={<Activity className="h-3.5 w-3.5" />}>
              Execution History
            </TabsTrigger>
          </TabsList>

          <TabsContent value="builder">
            <div className="grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
              <Card>
                <CardHeader>
                  <CardTitle>Workflow Builder</CardTitle>
                  <CardDescription>
                    Visual nodes stay authoritative in memory with exact YAML round-trip editing.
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
                  <CardTitle>Saved Workflows</CardTitle>
                  <CardDescription>Active and draft automation definitions.</CardDescription>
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
                            <Badge dot pill tone={workflow.enabled ? 'success' : 'neutral'}>
                              {workflow.triggerType}
                            </Badge>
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
                      title="No workflows saved"
                      description="Build your first trigger-to-action workflow on the left."
                      className="py-6"
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="macros">
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Create Canned Macro</CardTitle>
                  <CardDescription>
                    Reusable reply templates agents or workflows can invoke in one step.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void createMacro(workspaceId, {
                        title: macroTitle,
                        shortcut: null,
                        bodyMarkdown: macroBody
                      }).then(async () => {
                        toast.success('Macro created', macroTitle)
                        await reload()
                      })
                    }}
                  >
                    <div>
                      <Label>Title</Label>
                      <Input value={macroTitle} onChange={(e) => setMacroTitle(e.target.value)} />
                    </div>
                    <div>
                      <Label>Reply Markdown</Label>
                      <Textarea value={macroBody} onChange={(e) => setMacroBody(e.target.value)} />
                    </div>
                    <Button size="md" type="submit">
                      <Plus className="h-3.5 w-3.5" />
                      Create macro
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Saved Macros</CardTitle>
                  <CardDescription>Available workspace response templates.</CardDescription>
                </CardHeader>
                <CardContent>
                  {data?.macros.length ? (
                    <div className="space-y-2.5">
                      {data.macros.map((macro: any) => (
                        <div
                          key={macro.id}
                          className="rounded-xl border border-border/80 bg-background/60 p-3 text-xs"
                        >
                          <p className="font-semibold text-foreground">{macro.title}</p>
                          <p className="mt-1 text-muted-foreground">{macro.bodyMarkdown}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<MessageSquare className="h-4 w-4" />}
                      title="No macros yet"
                      description="Create a canned response template to speed up repetitive replies."
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="sla">
            <Card>
              <CardHeader>
                <CardTitle>SLA Policies</CardTitle>
                <CardDescription>
                  Response and resolution targets evaluated with workspace business hours.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data?.slaPolicies.length ? (
                  <div className="space-y-2.5">
                    {data.slaPolicies.map((policy: any) => (
                      <div
                        key={policy.id}
                        className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-4 py-3 text-xs"
                      >
                        <span className="font-semibold text-foreground">{policy.name}</span>
                        <Badge pill tone="warning">
                          Warning at {Math.round(policy.warningThreshold * 100)}%
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<ShieldCheck className="h-4 w-4" />}
                    title="No custom SLA policies yet"
                    description="The automation engine evaluates matching policies with business hours when conversations are created."
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="runs">
            <Card>
              <CardHeader>
                <CardTitle>Execution History</CardTitle>
                <CardDescription>Recent deterministic workflow evaluations.</CardDescription>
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
                    title="No workflow runs yet"
                    description="Executions will stream here whenever triggers fire."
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
