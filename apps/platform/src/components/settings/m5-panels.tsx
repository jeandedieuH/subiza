/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
/* biome-ignore-all lint/correctness/useExhaustiveDependencies: Panel data reloads intentionally use caller-controlled dependency passthrough. */
import {
  Activity,
  Check,
  Clock,
  Code2,
  Copy,
  GitBranch,
  KeyRound,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  Webhook,
  Workflow
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { WorkflowBuilder } from '@/components/workflows/workflow-builder'
import {
  createApiKey,
  createIntegration,
  createIssue,
  createLiveCardEndpoint,
  createMacro,
  createWebhook,
  fetchAutomationData,
  fetchDeveloperData,
  fetchIntegrations,
  replayWebhookDelivery
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

interface PanelProps {
  workspaceId: string
}

function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  async function reload() {
    setLoading(true)
    try {
      setData(await loader())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void reload()
  }, deps)
  return { data, error, loading, reload }
}

export function DeveloperPanel({ workspaceId }: PanelProps) {
  const { data, error, loading, reload } = useAsyncData(
    () => fetchDeveloperData(workspaceId),
    [workspaceId]
  )
  const [keyName, setKeyName] = useState('Automation key')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [cardName, setCardName] = useState('Customer context')
  const [cardUrl, setCardUrl] = useState('')
  const [secretBanner, setSecretBanner] = useState<string | null>(null)
  const [copiedSecret, setCopiedSecret] = useState(false)

  async function run(action: () => Promise<unknown>, message: string) {
    try {
      const result = (await action()) as { plaintextKey?: string; signingSecret?: string }
      const secret = result.plaintextKey ?? result.signingSecret ?? null
      if (secret) setSecretBanner(`${message} — ${secret}`)
      toast.success(message)
      await reload()
    } catch (err) {
      toast.error('Action failed', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Developer Platform"
        description="Scoped API keys, Standard Webhooks with DLQ replay, and Live Customer Cards. OpenAPI docs available at /docs."
        badge={<Badge pill>REST &amp; Webhooks</Badge>}
      />

      <PageContent maxWidth="lg">
        {secretBanner ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary-subtle/50 px-4 py-3 text-xs">
            <span className="font-mono text-foreground">{secretBanner}</span>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                void navigator.clipboard.writeText(secretBanner)
                setCopiedSecret(true)
                toast.success('Copied to clipboard')
                window.setTimeout(() => setCopiedSecret(false), 1600)
              }}
            >
              {copiedSecret ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedSecret ? 'Copied' : 'Copy'}
            </Button>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <Tabs defaultValue="keys">
          <TabsList>
            <TabsTrigger value="keys" icon={<KeyRound className="h-3.5 w-3.5" />}>
              API Keys
            </TabsTrigger>
            <TabsTrigger value="webhooks" icon={<Webhook className="h-3.5 w-3.5" />}>
              Webhooks &amp; DLQ
            </TabsTrigger>
            <TabsTrigger value="cards" icon={<Code2 className="h-3.5 w-3.5" />}>
              Live Customer Cards
            </TabsTrigger>
          </TabsList>

          <TabsContent value="keys">
            <Card>
              <CardHeader>
                <CardTitle>Scoped REST API Keys</CardTitle>
                <CardDescription>
                  Issue workspace-scoped bearer tokens for server-to-server integrations.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createApiKey(workspaceId, {
                          name: keyName,
                          scopes: ['conversations:read', 'conversations:write']
                        }),
                      'API key created'
                    )
                  }}
                >
                  <Input
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="Key label"
                    className="min-w-52 flex-1"
                  />
                  <Button size="md" type="submit">
                    <Plus className="h-3.5 w-3.5" />
                    Create key
                  </Button>
                </form>

                {loading ? (
                  <Skeleton className="h-16 w-full rounded-xl" />
                ) : data?.apiKeys.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.apiKeys.map((key: any) => (
                      <div
                        key={key.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-medium text-foreground">{key.name}</span>
                          <span className="ml-2 font-mono text-subtle-foreground">
                            {key.keyPrefix}
                          </span>
                        </div>
                        <Badge dot pill tone={key.revokedAt ? 'destructive' : 'success'}>
                          {key.revokedAt ? 'Revoked' : 'Active'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<KeyRound className="h-4 w-4" />}
                    title="No API keys issued"
                    description="Create a scoped REST API key above to authenticate external requests."
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="webhooks">
            <Card>
              <CardHeader>
                <CardTitle>Standard Webhooks &amp; Deliveries</CardTitle>
                <CardDescription>
                  Subscribe to conversation, AI escalation, SLA, and issue lifecycle events.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createWebhook(workspaceId, {
                          url: webhookUrl,
                          events: [
                            'conversation.created',
                            'timeline_event.created',
                            'ai.escalated',
                            'sla.warning',
                            'sla.breached',
                            'issue.linked'
                          ]
                        }),
                      'Webhook created'
                    )
                  }}
                >
                  <Input
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://example.com/webhook"
                    className="min-w-60 flex-1 font-mono"
                  />
                  <Button size="md" type="submit">
                    <Plus className="h-3.5 w-3.5" />
                    Add endpoint
                  </Button>
                </form>

                {data?.webhooks.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.webhooks.map((hook: any) => (
                      <div key={hook.id} className="space-y-1 px-4 py-2.5 text-xs">
                        <p className="font-mono text-foreground">{hook.url}</p>
                        <p className="type-caption text-subtle-foreground">
                          {hook.events.join(' · ')}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="space-y-2 border-t border-border/70 pt-4">
                  <p className="text-xs font-semibold text-foreground">Deliveries / DLQ</p>
                  {data?.deliveries.length ? (
                    <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                      {data.deliveries.map((delivery: any) => (
                        <div
                          key={delivery.id}
                          className="flex items-center gap-3 px-4 py-2.5 text-xs"
                        >
                          <Badge
                            pill
                            tone={
                              delivery.status === 'delivered'
                                ? 'success'
                                : delivery.status === 'dlq'
                                  ? 'destructive'
                                  : 'warning'
                            }
                          >
                            {delivery.status}
                          </Badge>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {delivery.eventType}
                            </span>{' '}
                            · {delivery.lastError ?? delivery.lastStatusCode ?? 'pending'}
                          </span>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() =>
                              void run(
                                () => replayWebhookDelivery(workspaceId, delivery.id),
                                'Delivery replayed'
                              )
                            }
                          >
                            <RefreshCw className="h-3 w-3" />
                            Replay
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-subtle-foreground">No webhook deliveries yet.</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cards">
            <Card>
              <CardHeader>
                <CardTitle>Live Customer Cards</CardTitle>
                <CardDescription>
                  Render real-time billing, subscription, or order data inside the Inbox Contact
                  Inspector.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-3 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createLiveCardEndpoint(workspaceId, {
                          name: cardName,
                          webhookUrl: cardUrl
                        }),
                      'Live card created'
                    )
                  }}
                >
                  <div>
                    <Label>Card Name</Label>
                    <Input value={cardName} onChange={(e) => setCardName(e.target.value)} />
                  </div>
                  <div>
                    <Label>Endpoint URL</Label>
                    <Input
                      value={cardUrl}
                      onChange={(e) => setCardUrl(e.target.value)}
                      placeholder="https://example.com/live-card"
                      className="font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button size="md" type="submit">
                      <Plus className="h-3.5 w-3.5" />
                      Add live card
                    </Button>
                  </div>
                </form>

                {data?.liveCards.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.liveCards.map((card: any) => (
                      <div key={card.id} className="px-4 py-2.5 text-xs">
                        <span className="font-medium text-foreground">{card.name}</span> ·{' '}
                        <span className="font-mono text-subtle-foreground">{card.webhookUrl}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Code2 className="h-4 w-4" />}
                    title="No live card endpoints"
                    description="Register an HTTPS endpoint above to surface live account cards in the inspector."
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

export function IntegrationsPanel({ workspaceId }: PanelProps) {
  const { data, error, reload } = useAsyncData(() => fetchIntegrations(workspaceId), [workspaceId])
  const [provider, setProvider] = useState<keyof typeof providerConfigExamples>('github')
  const [name, setName] = useState('Engineering')
  const [config, setConfig] = useState('{"token":"…","owner":"acme","repo":"app"}')
  const [conversationId, setConversationId] = useState('')
  const [title, setTitle] = useState('Customer-reported issue')
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <PageShell>
      <PageHeader
        title="Engineering Integrations"
        description="Connect GitHub Issues, Linear, Slack Connect, and Discord with two-way thread sync."
        badge={<Badge pill>2-Way Sync</Badge>}
      />

      <PageContent maxWidth="xl">
        {notice ? (
          <div className="rounded-xl border border-primary/40 bg-primary-subtle/40 px-4 py-2.5 text-xs text-foreground">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 px-4 py-2.5 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Connect Provider</CardTitle>
              <CardDescription>Choose an engineering or chat integration target.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['github', 'GitHub'],
                    ['linear', 'Linear'],
                    ['slack', 'Slack'],
                    ['discord', 'Discord']
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      // Swapping providers should never leave mismatched secret fields in the form.
                      setProvider(key)
                      setConfig(providerConfigExamples[key])
                    }}
                    className={cn(
                      'cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                      provider === key
                        ? 'border-primary/50 bg-primary-subtle/50 text-foreground'
                        : 'border-border/80 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void createIntegration(workspaceId, {
                    provider,
                    name,
                    config: JSON.parse(config)
                  })
                    .then(() => {
                      setNotice('Connection created')
                      toast.success('Integration connected', name)
                      void reload()
                    })
                    .catch((err) => {
                      const msg = err instanceof Error ? err.message : String(err)
                      setNotice(msg)
                      toast.error('Connection failed', msg)
                    })
                }}
              >
                <div>
                  <Label>Connection Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <p className="type-caption text-muted-foreground">{providerSetupHelp[provider]}</p>
                <div>
                  <Label>Configuration JSON</Label>
                  <Textarea
                    mono
                    value={config}
                    onChange={(e) => setConfig(e.target.value)}
                    className="min-h-24"
                  />
                </div>
                <Button size="md" type="submit">
                  <Plus className="h-3.5 w-3.5" />
                  Save connection
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Connections</CardTitle>
              <CardDescription>Configured external engineering and chat bridges.</CardDescription>
            </CardHeader>
            <CardContent>
              {data?.connections.length ? (
                <div className="space-y-2.5">
                  {data.connections.map((connection: any) => (
                    <div
                      key={connection.id}
                      className="space-y-1.5 rounded-xl border border-border/80 bg-background/60 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{connection.name}</span>
                        <Badge pill tone="accent">
                          {connection.provider}
                        </Badge>
                      </div>
                      <p className="type-caption text-muted-foreground">
                        {Object.entries(connection.details)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(' · ')}
                      </p>
                      <p className="truncate font-mono type-micro text-subtle-foreground">
                        {connection.webhookUrl}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<GitBranch className="h-4 w-4" />}
                  title="No connections configured"
                  description="Connect GitHub, Linear, Slack, or Discord on the left."
                />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Create Linked Issue</CardTitle>
              <CardDescription>
                Escalate a customer conversation directly into GitHub or Linear.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void createIssue(workspaceId, {
                    provider: provider === 'linear' ? 'linear' : 'github',
                    conversationId,
                    title,
                    body: 'Created from Subiza conversation'
                  })
                    .then((result: any) => {
                      setNotice(`Linked ${result.link.externalId}`)
                      toast.success('Issue linked', result.link.externalId)
                    })
                    .catch((err) => {
                      const msg = err instanceof Error ? err.message : String(err)
                      setNotice(msg)
                      toast.error('Failed to link issue', msg)
                    })
                }}
              >
                <div>
                  <Label>Conversation ID</Label>
                  <Input
                    value={conversationId}
                    onChange={(e) => setConversationId(e.target.value)}
                    placeholder="conv_<uuid>"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Issue Title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <Button size="md" type="submit">
                  <Link2 className="h-3.5 w-3.5" />
                  Create issue
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>External Thread Links</CardTitle>
              <CardDescription>
                Issues and engineering threads bound to inbox tickets.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data?.links.length ? (
                <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                  {data.links.map((link: any) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge pill>{link.provider}</Badge>
                        <a
                          className="font-mono text-primary-text hover:underline"
                          href={link.externalUrl ?? '#'}
                        >
                          {link.externalId}
                        </a>
                      </div>
                      <Badge pill tone="neutral">
                        {link.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<Link2 className="h-4 w-4" />}
                  title="No external links yet"
                  description="Linked GitHub issues and Linear tickets will appear here."
                />
              )}
            </CardContent>
          </Card>
        </div>
      </PageContent>
    </PageShell>
  )
}

const providerConfigExamples = {
  github: '{"token":"…","owner":"acme","repo":"app"}',
  linear: '{"apiKey":"…","teamId":"…"}',
  slack: '{"botToken":"xoxb-…","signingSecret":"…"}',
  discord: '{"botToken":"…","publicKey":"…","defaultChannelId":"…","channelIds":["…"]}'
} as const

const providerSetupHelp: Record<keyof typeof providerConfigExamples, string> = {
  github: 'GitHub creates customer-linked issues in the configured repository.',
  linear: 'Linear creates customer-linked issues in the configured team.',
  slack:
    'Add the displayed webhook URL as a Slack Events API request URL and subscribe to message events. Agent replies are posted back into the source thread.',
  discord:
    'Discord interactions are signature-verified; normal channel messages are ingested by the secure bot poller across channelIds (or defaultChannelId). Agent replies are posted back to the channel.'
}
