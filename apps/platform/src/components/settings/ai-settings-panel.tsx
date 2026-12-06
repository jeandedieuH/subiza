import type { AiProvider, UpsertAiAgentInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  BarChart3,
  Bot,
  Cpu,
  KeyRound,
  Save,
  ShieldCheck,
  Sparkles,
  Users
} from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { AssistantsTab } from '@/components/settings/ai/assistants-tab'
import { MonitorsTab } from '@/components/settings/ai/monitors-tab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { fetchAiConfig, fetchAiUsage, saveAiAgent, saveAiProviderConfig } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const PROVIDERS: AiProvider[] = [
  'gateway',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'ollama',
  'vllm'
]

const AUTONOMY_MODES: ReadonlyArray<{
  value: UpsertAiAgentInput['autonomyMode']
  label: string
  description: string
}> = [
  {
    value: 'off',
    label: 'Off',
    description: 'AI routing and automated replies are paused for this workspace.'
  },
  {
    value: 'copilot_only',
    label: 'Copilot Only',
    description: 'Draft suggested replies on demand inside the agent composer.'
  },
  {
    value: 'autonomous',
    label: 'Autonomous',
    description: 'Auto-respond when grounded confidence meets your threshold.'
  }
]

interface ProviderFormState {
  apiKey: string
  baseUrl: string
  enabled: boolean
}

const EMPTY_PROVIDER_STATE: Record<AiProvider, ProviderFormState> = {
  gateway: { apiKey: '', baseUrl: '', enabled: false },
  openai: { apiKey: '', baseUrl: '', enabled: false },
  anthropic: { apiKey: '', baseUrl: '', enabled: false },
  gemini: { apiKey: '', baseUrl: '', enabled: false },
  openrouter: { apiKey: '', baseUrl: '', enabled: false },
  ollama: { apiKey: '', baseUrl: '', enabled: false },
  vllm: { apiKey: '', baseUrl: '', enabled: false }
}

export function AiSettingsPanel({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [providers, setProviders] = useState(EMPTY_PROVIDER_STATE)
  const [agentForm, setAgentForm] = useState<UpsertAiAgentInput>({
    name: 'Subiza AI',
    autonomyMode: 'copilot_only',
    routerModel: 'openai:gpt-4o-mini',
    agentModel: 'openai:gpt-4o-mini',
    copilotModel: 'openai:gpt-4o',
    confidenceThreshold: 0.75,
    systemPrompt: '',
    piiRedactionEnabled: true,
    topicRules: {},
    inactivityMode: 'wait',
    inactivityMinutes: 1440,
    closingMessageMarkdown: null,
    burstDebounceMs: 2500,
    memoryEnabled: false,
    faqMiningEnabled: false,
    includeCitations: true
  })

  const configQuery = useQuery({
    queryKey: ['ai-config', workspaceId],
    queryFn: () => fetchAiConfig(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })
  const usageQuery = useQuery({
    queryKey: ['ai-usage', workspaceId],
    queryFn: () => fetchAiUsage({ workspaceId: workspaceId ?? '' }),
    enabled: Boolean(workspaceId)
  })

  useEffect(() => {
    const data = configQuery.data
    if (!data) return
    setProviders((current) => {
      const next = { ...current }
      for (const provider of PROVIDERS) {
        const providerCfg = data.config.providers[provider]
        next[provider] = {
          apiKey: '',
          baseUrl: providerCfg?.baseUrl ?? '',
          enabled: providerCfg?.enabled ?? false
        }
      }
      return next
    })
    if (data.agent) {
      setAgentForm({
        name: data.agent.name,
        autonomyMode: data.agent.autonomyMode,
        routerModel: data.agent.routerModel,
        agentModel: data.agent.agentModel,
        copilotModel: data.agent.copilotModel,
        confidenceThreshold: data.agent.confidenceThreshold,
        systemPrompt: data.agent.systemPrompt,
        piiRedactionEnabled: data.agent.piiRedactionEnabled,
        topicRules: data.agent.topicRules,
        inactivityMode: data.agent.inactivityMode,
        inactivityMinutes: data.agent.inactivityMinutes,
        closingMessageMarkdown: data.agent.closingMessageMarkdown,
        burstDebounceMs: data.agent.burstDebounceMs,
        memoryEnabled: data.agent.memoryEnabled,
        faqMiningEnabled: data.agent.faqMiningEnabled,
        includeCitations: data.agent.includeCitations
      })
    }
  }, [configQuery.data])

  const saveProvidersMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('Workspace not selected')
      const payload: Record<string, { enabled: boolean; apiKey?: string; baseUrl?: string }> = {}
      for (const provider of PROVIDERS) {
        const state = providers[provider]
        payload[provider] = {
          enabled: state.enabled,
          ...(state.apiKey.trim() ? { apiKey: state.apiKey.trim() } : {}),
          ...(state.baseUrl.trim() ? { baseUrl: state.baseUrl.trim() } : {})
        }
      }
      return saveAiProviderConfig({ workspaceId, data: { providers: payload as never } })
    },
    onSuccess: async () => {
      toast.success('AI provider credentials saved')
      await queryClient.invalidateQueries({ queryKey: ['ai-config', workspaceId] })
    },
    onError: (err) => toast.error('Failed to save providers', err.message)
  })

  const saveAgentMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('Workspace not selected')
      return saveAiAgent({ workspaceId, data: agentForm })
    },
    onSuccess: async () => {
      toast.success('AI agent settings updated')
      await queryClient.invalidateQueries({ queryKey: ['ai-config', workspaceId] })
    },
    onError: (err) => toast.error('Failed to save AI agent', err.message)
  })

  function updateProvider(provider: AiProvider, patch: Partial<ProviderFormState>) {
    setProviders((current) => ({ ...current, [provider]: { ...current[provider], ...patch } }))
  }

  function submitProviders(event: FormEvent) {
    event.preventDefault()
    saveProvidersMutation.mutate()
  }

  function submitAgent(event: FormEvent) {
    event.preventDefault()
    saveAgentMutation.mutate()
  }

  const managed = configQuery.data?.managed
  const isManagedLocked = Boolean(managed?.enabled && !managed.allowByokOverride)
  const budgetPct =
    managed?.monthlyBudgetUsd && managed.monthlyBudgetUsd > 0
      ? Math.min(100, Math.round((managed.monthlySpendUsd / managed.monthlyBudgetUsd) * 100))
      : 0

  if (!workspaceId) return null

  return (
    <PageShell>
      <PageHeader
        title="AI Engine"
        description={
          isManagedLocked
            ? 'Configure Subiza Cloud AI autonomy rules, confidence thresholds, PII redaction, and inspect usage.'
            : 'Configure workspace-owned BYOK providers, autonomy rules, PII redaction, and inspect token spend.'
        }
        badge={
          <Badge dot pill tone="accent">
            {isManagedLocked
              ? 'Subiza Cloud AI'
              : managed?.enabled
                ? 'Enterprise BYOK Opt-in'
                : '$0 BYOK Markup'}
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        {managed?.enabled ? (
          <Card className="mb-5">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Managed by Subiza Cloud</CardTitle>
                  <CardDescription>
                    Models and routing are orchestrated via Vercel AI Gateway for your{' '}
                    <span className="font-medium capitalize text-foreground">
                      {managed.planTier}
                    </span>{' '}
                    plan.
                  </CardDescription>
                </div>
                <Badge dot pill tone={managed.killSwitchMode === 'active' ? 'success' : 'warning'}>
                  {managed.killSwitchMode === 'active'
                    ? 'Engine Active'
                    : managed.killSwitchMode === 'copilot_only'
                      ? 'Copilot-Only Guard'
                      : 'Paused'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                  <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                    Router
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-foreground">
                    {managed.effectiveModels.router}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                  <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                    Support Agent
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-foreground">
                    {managed.effectiveModels.supportAgent}
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2">
                  <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                    Copilot
                  </p>
                  <p className="mt-1 truncate font-mono text-xs text-foreground">
                    {managed.effectiveModels.copilot}
                  </p>
                </div>
              </div>
              {managed.monthlyBudgetUsd !== null ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Monthly Cloud AI budget</span>
                    <span className="font-mono tabular-nums text-foreground">
                      ${managed.monthlySpendUsd.toFixed(4)} / ${managed.monthlyBudgetUsd.toFixed(2)}{' '}
                      ({budgetPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        'h-full rounded-full transition-[width]',
                        managed.quotaExceeded ? 'bg-destructive' : 'bg-primary'
                      )}
                      style={{ width: `${budgetPct}%` }}
                    />
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <Tabs defaultValue="agent">
          <TabsList>
            <TabsTrigger value="agent" icon={<Bot className="h-3.5 w-3.5" />}>
              Agent &amp; Autonomy
            </TabsTrigger>
            <TabsTrigger value="assistants" icon={<Users className="h-3.5 w-3.5" />}>
              Assistants &amp; Bindings
            </TabsTrigger>
            <TabsTrigger value="monitors" icon={<BarChart3 className="h-3.5 w-3.5" />}>
              Semantic Monitors
            </TabsTrigger>
            {!isManagedLocked ? (
              <TabsTrigger value="providers" icon={<KeyRound className="h-3.5 w-3.5" />}>
                BYOK Providers
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="usage" icon={<Activity className="h-3.5 w-3.5" />}>
              Usage &amp; Spend
            </TabsTrigger>
          </TabsList>

          <TabsContent value="agent">
            <Card>
              <CardHeader>
                <CardTitle>Routing &amp; Autonomy</CardTitle>
                <CardDescription>
                  Router and support-agent outputs use Zod structured contracts. Low confidence
                  automatically escalates to a human agent.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={submitAgent} className="space-y-5">
                  <div>
                    <Label>Autonomy mode</Label>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {AUTONOMY_MODES.map((mode) => {
                        const isSelected = agentForm.autonomyMode === mode.value
                        return (
                          <button
                            key={mode.value}
                            type="button"
                            onClick={() =>
                              setAgentForm((current) => ({
                                ...current,
                                autonomyMode: mode.value
                              }))
                            }
                            className={cn(
                              'cursor-pointer rounded-xl border p-3.5 text-left transition-colors',
                              isSelected
                                ? 'border-primary/50 bg-primary-subtle/50'
                                : 'border-border/80 bg-background/60 hover:bg-accent/50'
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-foreground">
                                {mode.label}
                              </span>
                              <span
                                className={cn(
                                  'h-2 w-2 rounded-full',
                                  isSelected ? 'bg-primary' : 'bg-border'
                                )}
                              />
                            </div>
                            <p className="mt-1 type-caption leading-relaxed text-muted-foreground">
                              {mode.description}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <Label className="mb-0">Confidence threshold</Label>
                        <span className="font-mono type-caption font-semibold text-primary-text tabular-nums">
                          {Math.round(agentForm.confidenceThreshold * 100)}%
                        </span>
                      </div>
                      <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-background/60 px-3 py-2">
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={agentForm.confidenceThreshold}
                          onChange={(event) =>
                            setAgentForm((current) => ({
                              ...current,
                              confidenceThreshold: Number(event.target.value)
                            }))
                          }
                          className="w-full accent-[var(--primary)] cursor-pointer"
                          aria-label="Confidence threshold slider"
                        />
                        <Input
                          type="number"
                          min="0"
                          max="1"
                          step="0.01"
                          value={agentForm.confidenceThreshold}
                          onChange={(event) =>
                            setAgentForm((current) => ({
                              ...current,
                              confidenceThreshold: Number(event.target.value)
                            }))
                          }
                          className="h-7 w-20 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-border/80 bg-background/60 px-4 py-3">
                      <div className="pr-3">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                          <ShieldCheck className="h-3.5 w-3.5 text-success" />
                          PII Redaction
                        </div>
                        <p className="mt-0.5 type-caption text-muted-foreground">
                          Scrub emails, phones &amp; tokens before external LLM calls.
                        </p>
                      </div>
                      <Switch
                        aria-label="Redact PII before external LLM calls"
                        checked={agentForm.piiRedactionEnabled}
                        onCheckedChange={(checked) =>
                          setAgentForm((current) => ({
                            ...current,
                            piiRedactionEnabled: checked
                          }))
                        }
                      />
                    </div>
                  </div>

                  {!isManagedLocked ? (
                    <div className="grid gap-4 md:grid-cols-3">
                      {(
                        [
                          ['routerModel', 'Router model'],
                          ['agentModel', 'Support agent model'],
                          ['copilotModel', 'Copilot model']
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key}>
                          <Label>{label}</Label>
                          <Input
                            value={agentForm[key]}
                            onChange={(event) =>
                              setAgentForm((current) => ({ ...current, [key]: event.target.value }))
                            }
                            placeholder="openai:gpt-4o-mini"
                            className="font-mono"
                          />
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div>
                    <Label>Workspace system prompt</Label>
                    <Textarea
                      value={agentForm.systemPrompt}
                      onChange={(event) =>
                        setAgentForm((current) => ({
                          ...current,
                          systemPrompt: event.target.value
                        }))
                      }
                      className="min-h-28"
                      placeholder="Tone, escalation topics, prohibited claims, locale guidance..."
                    />
                  </div>

                  {saveAgentMutation.error ? (
                    <p className="text-xs text-destructive">{saveAgentMutation.error.message}</p>
                  ) : null}

                  <Button type="submit" disabled={saveAgentMutation.isPending}>
                    <Sparkles className="h-3.5 w-3.5" />
                    {saveAgentMutation.isPending ? 'Saving...' : 'Save AI Agent'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="assistants">
            {workspaceId ? (
              <AssistantsTab workspaceId={workspaceId} isManagedLocked={isManagedLocked} />
            ) : null}
          </TabsContent>

          <TabsContent value="monitors">
            {workspaceId ? <MonitorsTab workspaceId={workspaceId} /> : null}
          </TabsContent>

          {!isManagedLocked ? (
            <TabsContent value="providers">
              <Card>
                <CardHeader>
                  <CardTitle>BYOK Providers</CardTitle>
                  <CardDescription>
                    Keys are encrypted with AES-GCM and workspace AAD binding. Leave key fields
                    blank to preserve existing credentials.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={submitProviders} className="space-y-4">
                    <div className="grid gap-3.5 md:grid-cols-2">
                      {PROVIDERS.map((provider) => {
                        const publicState = configQuery.data?.config.providers[provider]
                        const state = providers[provider]
                        return (
                          <div
                            key={provider}
                            className={cn(
                              'rounded-xl border p-4 transition-colors',
                              state.enabled
                                ? 'border-primary/40 bg-background/80'
                                : 'border-border/80 bg-background/40'
                            )}
                          >
                            <div className="mb-3 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Cpu className="h-3.5 w-3.5 text-primary-text" />
                                <span className="text-xs font-semibold capitalize text-foreground">
                                  {provider}
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5">
                                {publicState?.configured ? (
                                  <Badge dot pill tone="success">
                                    Configured
                                  </Badge>
                                ) : (
                                  <Badge pill>Unconfigured</Badge>
                                )}
                                <Switch
                                  aria-label={`Enable ${provider}`}
                                  checked={state.enabled}
                                  onCheckedChange={(checked) =>
                                    updateProvider(provider, { enabled: checked })
                                  }
                                />
                              </div>
                            </div>
                            <div className="space-y-2">
                              <Input
                                type="password"
                                value={state.apiKey}
                                onChange={(event) =>
                                  updateProvider(provider, { apiKey: event.target.value })
                                }
                                placeholder={
                                  publicState?.configured
                                    ? 'API key saved — enter to rotate'
                                    : 'API key (optional for local providers)'
                                }
                              />
                              <Input
                                value={state.baseUrl}
                                onChange={(event) =>
                                  updateProvider(provider, { baseUrl: event.target.value })
                                }
                                placeholder="Custom base URL (optional)"
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    {saveProvidersMutation.error ? (
                      <p className="text-xs text-destructive">
                        {saveProvidersMutation.error.message}
                      </p>
                    ) : null}
                    <Button type="submit" disabled={saveProvidersMutation.isPending}>
                      <Save className="h-3.5 w-3.5" />
                      {saveProvidersMutation.isPending
                        ? 'Saving...'
                        : 'Save Provider Configuration'}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </TabsContent>
          ) : null}

          <TabsContent value="usage">
            <Card>
              <CardHeader>
                <CardTitle>Usage Ledger</CardTitle>
                <CardDescription>
                  Latest provider, model, token, cost, and latency telemetry for this workspace.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {usageQuery.data?.entries.length ? (
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                        <tr>
                          <th className="px-3.5 py-2.5 font-medium">Tier</th>
                          <th className="px-3.5 py-2.5 font-medium">Model</th>
                          <th className="px-3.5 py-2.5 font-medium">Tokens</th>
                          <th className="px-3.5 py-2.5 font-medium">Cost</th>
                          <th className="px-3.5 py-2.5 font-medium">Latency</th>
                          <th className="px-3.5 py-2.5 font-medium">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70 bg-background/50">
                        {usageQuery.data.entries.slice(0, 30).map((entry) => (
                          <tr key={entry.id} className="hover:bg-accent/40">
                            <td className="px-3.5 py-2.5">
                              <Badge pill>{entry.tier}</Badge>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-foreground/90">
                              {entry.provider}/{entry.model}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted-foreground">
                              {entry.inputTokens}+{entry.outputTokens}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-foreground/90">
                              {entry.estimatedCostUsd === null
                                ? '—'
                                : `$${entry.estimatedCostUsd.toFixed(6)}`}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted-foreground">
                              {entry.latencyMs}ms
                            </td>
                            <td className="px-3.5 py-2.5 text-muted-foreground">
                              {new Date(entry.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState
                    icon={<Activity className="h-4 w-4" />}
                    title="No AI usage recorded yet"
                    description="Token and latency telemetry will appear here once Copilot or autonomous turns run."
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
