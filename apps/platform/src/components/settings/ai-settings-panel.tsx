import type { AiProvider, UpsertAiAgentInput } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Save, Sparkles } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fetchAiConfig, fetchAiUsage, saveAiAgent, saveAiProviderConfig } from '@/lib/api'

const PROVIDERS: AiProvider[] = ['openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'vllm']

interface ProviderFormState {
  apiKey: string
  baseUrl: string
  enabled: boolean
}

const EMPTY_PROVIDER_STATE: Record<AiProvider, ProviderFormState> = {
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
    topicRules: {}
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
        next[provider] = {
          apiKey: '',
          baseUrl: data.config.providers[provider].baseUrl ?? '',
          enabled: data.config.providers[provider].enabled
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
        topicRules: data.agent.topicRules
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
      await queryClient.invalidateQueries({ queryKey: ['ai-config', workspaceId] })
    }
  })

  const saveAgentMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('Workspace not selected')
      return saveAiAgent({ workspaceId, data: agentForm })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['ai-config', workspaceId] })
    }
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

  if (!workspaceId) return null

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <Bot className="h-5 w-5 text-primary-text" /> AI Engine
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Configure workspace-owned BYOK providers, autonomy, citations, PII redaction, and
            inspect model spend.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>BYOK providers</CardTitle>
            <CardDescription>
              Keys are encrypted with the workspace as AES-GCM additional authenticated data. Blank
              key fields preserve existing secrets.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitProviders} className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                {PROVIDERS.map((provider) => {
                  const publicState = configQuery.data?.config.providers[provider]
                  const state = providers[provider]
                  return (
                    <div key={provider} className="rounded-lg border border-border p-3">
                      <div className="mb-3 flex items-center justify-between">
                        <Label className="capitalize">{provider}</Label>
                        <div className="flex items-center gap-2">
                          {publicState?.configured ? (
                            <Badge tone="success">configured</Badge>
                          ) : (
                            <Badge>not configured</Badge>
                          )}
                          <label className="flex items-center gap-1 type-caption text-muted-foreground">
                            <input
                              type="checkbox"
                              checked={state.enabled}
                              onChange={(event) =>
                                updateProvider(provider, { enabled: event.target.checked })
                              }
                            />
                            enabled
                          </label>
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
                <p className="text-sm text-destructive">{saveProvidersMutation.error.message}</p>
              ) : null}
              <Button type="submit" disabled={saveProvidersMutation.isPending} className="gap-2">
                <Save className="h-4 w-4" />
                {saveProvidersMutation.isPending ? 'Saving...' : 'Save provider configuration'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Routing and autonomy</CardTitle>
            <CardDescription>
              Router and support-agent output use Zod structured contracts. Low confidence
              automatically escalates to a human.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitAgent} className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Autonomy mode</Label>
                <select
                  value={agentForm.autonomyMode}
                  onChange={(event) =>
                    setAgentForm((current) => ({
                      ...current,
                      autonomyMode: event.target.value as UpsertAiAgentInput['autonomyMode']
                    }))
                  }
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                >
                  <option value="off">Off</option>
                  <option value="copilot_only">Copilot only</option>
                  <option value="autonomous">Autonomous replies</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label>Confidence threshold</Label>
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
                />
              </div>
              {(
                [
                  ['routerModel', 'Router model'],
                  ['agentModel', 'Support agent model'],
                  ['copilotModel', 'Copilot model']
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="space-y-2">
                  <Label>{label}</Label>
                  <Input
                    value={agentForm[key]}
                    onChange={(event) =>
                      setAgentForm((current) => ({ ...current, [key]: event.target.value }))
                    }
                    placeholder="openai:gpt-4o-mini"
                  />
                </div>
              ))}
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={agentForm.piiRedactionEnabled}
                    onChange={(event) =>
                      setAgentForm((current) => ({
                        ...current,
                        piiRedactionEnabled: event.target.checked
                      }))
                    }
                  />
                  Redact PII before external LLM calls
                </label>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Workspace system prompt</Label>
                <textarea
                  value={agentForm.systemPrompt}
                  onChange={(event) =>
                    setAgentForm((current) => ({ ...current, systemPrompt: event.target.value }))
                  }
                  className="min-h-28 w-full rounded-md border border-border bg-background p-3 text-sm"
                  placeholder="Tone, escalation topics, prohibited claims, locale guidance..."
                />
              </div>
              {saveAgentMutation.error ? (
                <p className="text-sm text-destructive md:col-span-2">
                  {saveAgentMutation.error.message}
                </p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={saveAgentMutation.isPending} className="gap-2">
                  <Sparkles className="h-4 w-4" />
                  {saveAgentMutation.isPending ? 'Saving...' : 'Save AI agent'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage ledger</CardTitle>
            <CardDescription>
              Latest provider/model/token/cost telemetry for this workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {usageQuery.data?.entries.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-subtle-foreground">
                    <tr>
                      <th className="py-2 pr-3">Tier</th>
                      <th className="py-2 pr-3">Model</th>
                      <th className="py-2 pr-3">Tokens</th>
                      <th className="py-2 pr-3">Cost</th>
                      <th className="py-2 pr-3">Latency</th>
                      <th className="py-2 pr-3">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageQuery.data.entries.slice(0, 30).map((entry) => (
                      <tr key={entry.id} className="border-t border-border">
                        <td className="py-2 pr-3">{entry.tier}</td>
                        <td className="py-2 pr-3 font-mono">
                          {entry.provider}/{entry.model}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {entry.inputTokens}+{entry.outputTokens}
                        </td>
                        <td className="py-2 pr-3 font-mono">
                          {entry.estimatedCostUsd === null
                            ? '—'
                            : `$${entry.estimatedCostUsd.toFixed(6)}`}
                        </td>
                        <td className="py-2 pr-3 font-mono">{entry.latencyMs}ms</td>
                        <td className="py-2 pr-3">{new Date(entry.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No AI usage has been recorded yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
