import {
  AI_AUTONOMY_MODE_VALUES,
  AI_INACTIVITY_MODE_VALUES,
  type AiAgentChannelBindingInput,
  type AiAgentDto,
  CONVERSATION_CHANNEL_VALUES,
  type ConversationChannel,
  type UpsertAiAgentInput
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Link2, Plus, Save, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  createAiAgentRecord,
  deleteAiAgentRecord,
  fetchAiAgents,
  saveAiAgentBindings,
  updateAiAgentRecord
} from '@/lib/api'
import { toast } from '@/stores/toast-store'

const DEFAULT_FORM: UpsertAiAgentInput = {
  name: 'Support Assistant',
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
}

export function AssistantsTab({
  workspaceId,
  isManagedLocked
}: {
  workspaceId: string
  isManagedLocked: boolean
}) {
  const queryClient = useQueryClient()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<UpsertAiAgentInput>(DEFAULT_FORM)
  const [bindingChannel, setBindingChannel] = useState<ConversationChannel | ''>('')
  const [bindingLocale, setBindingLocale] = useState('')
  const [bindingPriority, setBindingPriority] = useState(0)
  const [bindingsDraft, setBindingsDraft] = useState<AiAgentChannelBindingInput[]>([])

  const agentsQuery = useQuery({
    queryKey: ['ai-agents', workspaceId],
    queryFn: () => fetchAiAgents(workspaceId),
    enabled: Boolean(workspaceId)
  })

  function loadIntoEditor(agent: AiAgentDto) {
    setEditingId(agent.id)
    setForm({
      name: agent.name,
      autonomyMode: agent.autonomyMode,
      routerModel: agent.routerModel,
      agentModel: agent.agentModel,
      copilotModel: agent.copilotModel,
      confidenceThreshold: agent.confidenceThreshold,
      systemPrompt: agent.systemPrompt,
      piiRedactionEnabled: agent.piiRedactionEnabled,
      topicRules: agent.topicRules,
      inactivityMode: agent.inactivityMode ?? 'wait',
      inactivityMinutes: agent.inactivityMinutes ?? 1440,
      closingMessageMarkdown: agent.closingMessageMarkdown ?? null,
      burstDebounceMs: agent.burstDebounceMs ?? 2500,
      memoryEnabled: agent.memoryEnabled ?? false,
      faqMiningEnabled: agent.faqMiningEnabled ?? false,
      includeCitations: agent.includeCitations ?? true
    })
    setBindingsDraft(
      (agent.bindings ?? []).map((b) => ({
        channelConnectionId: b.channelConnectionId,
        channelType: b.channelType,
        audienceRules: b.audienceRules,
        schedule: b.schedule,
        priority: b.priority
      }))
    )
  }

  function resetEditor() {
    setEditingId(null)
    setForm(DEFAULT_FORM)
    setBindingsDraft([])
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const saved = editingId
        ? await updateAiAgentRecord({ workspaceId, agentId: editingId, data: form })
        : await createAiAgentRecord({ workspaceId, data: form })
      if (bindingsDraft.length > 0 || editingId) {
        await saveAiAgentBindings({
          workspaceId,
          agentId: saved.agent.id,
          bindings: bindingsDraft
        })
      }
      return saved
    },
    onSuccess: async (res) => {
      toast.success(editingId ? 'Assistant updated' : 'Assistant created')
      loadIntoEditor(res.agent)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['ai-agents', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['ai-config', workspaceId] })
      ])
    },
    onError: (err) => toast.error('Failed to save assistant', err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (agentId: string) => deleteAiAgentRecord({ workspaceId, agentId }),
    onSuccess: async () => {
      toast.success('Assistant removed')
      resetEditor()
      await queryClient.invalidateQueries({ queryKey: ['ai-agents', workspaceId] })
    },
    onError: (err) => toast.error('Failed to delete assistant', err.message)
  })

  function addBinding() {
    const audienceRules: Record<string, unknown> = {}
    if (bindingLocale.trim()) audienceRules.locale = bindingLocale.trim()
    setBindingsDraft((prev) => [
      ...prev,
      {
        channelType: bindingChannel || null,
        audienceRules,
        schedule: {},
        priority: bindingPriority
      }
    ])
    setBindingChannel('')
    setBindingLocale('')
    setBindingPriority(0)
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    saveMutation.mutate()
  }

  const agents = agentsQuery.data?.agents ?? []

  return (
    <div className="grid gap-5 xl:grid-cols-[320px_1fr]">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>AI Assistants</CardTitle>
            <Button type="button" size="xs" variant="secondary" onClick={resetEditor}>
              <Plus className="h-3 w-3" />
              New
            </Button>
          </div>
          <CardDescription>
            Specialize assistants by channel, language, and schedule.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {agents.length === 0 ? (
            <p className="type-caption text-muted-foreground">No assistants created yet.</p>
          ) : (
            agents.map((agent) => (
              <div
                key={agent.id}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition-colors ${
                  editingId === agent.id
                    ? 'border-primary/50 bg-primary-subtle/40'
                    : 'border-border/80 bg-background/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => loadIntoEditor(agent)}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <Bot className="h-3.5 w-3.5 text-primary-text shrink-0" />
                    <span className="truncate text-xs font-semibold text-foreground">
                      {agent.name}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge pill>{agent.autonomyMode}</Badge>
                    {(agent.bindings?.length ?? 0) > 0 ? (
                      <Badge pill tone="info">
                        {agent.bindings?.length} rule{agent.bindings?.length === 1 ? '' : 's'}
                      </Badge>
                    ) : null}
                  </div>
                </button>
                {agents.length > 1 ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={`Delete ${agent.name}`}
                    onClick={() => deleteMutation.mutate(agent.id)}
                  >
                    <Trash2 className="h-3 w-3 text-destructive" />
                  </Button>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{editingId ? `Edit ${form.name}` : 'Create AI Assistant'}</CardTitle>
          <CardDescription>
            Configure burst coalescing, inactivity automation, contact memory, and channel bindings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label>Assistant name</Label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                  placeholder="Billing AI"
                />
              </div>
              <div>
                <Label>Autonomy mode</Label>
                <select
                  value={form.autonomyMode}
                  onChange={(e) =>
                    setForm((c) => ({
                      ...c,
                      autonomyMode: e.target.value as UpsertAiAgentInput['autonomyMode']
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                >
                  {AI_AUTONOMY_MODE_VALUES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!isManagedLocked ? (
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <Label>Router model</Label>
                  <Input
                    value={form.routerModel}
                    onChange={(e) => setForm((c) => ({ ...c, routerModel: e.target.value }))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Agent model</Label>
                  <Input
                    value={form.agentModel}
                    onChange={(e) => setForm((c) => ({ ...c, agentModel: e.target.value }))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Copilot model</Label>
                  <Input
                    value={form.copilotModel}
                    onChange={(e) => setForm((c) => ({ ...c, copilotModel: e.target.value }))}
                    className="font-mono"
                  />
                </div>
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <Label>Burst debounce (ms)</Label>
                <Input
                  type="number"
                  min={0}
                  max={30000}
                  value={form.burstDebounceMs}
                  onChange={(e) =>
                    setForm((c) => ({ ...c, burstDebounceMs: Number(e.target.value) || 0 }))
                  }
                />
              </div>
              <div>
                <Label>Inactivity mode</Label>
                <select
                  value={form.inactivityMode}
                  onChange={(e) =>
                    setForm((c) => ({
                      ...c,
                      inactivityMode: e.target.value as UpsertAiAgentInput['inactivityMode']
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground"
                >
                  {AI_INACTIVITY_MODE_VALUES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Inactivity timeout (minutes)</Label>
                <Input
                  type="number"
                  min={1}
                  max={43200}
                  value={form.inactivityMinutes}
                  onChange={(e) =>
                    setForm((c) => ({ ...c, inactivityMinutes: Number(e.target.value) || 1440 }))
                  }
                />
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className="flex items-center justify-between rounded-lg border border-border/80 px-3 py-2">
                <span className="text-xs font-medium">Contact Memory</span>
                <Switch
                  checked={form.memoryEnabled}
                  onCheckedChange={(checked) => setForm((c) => ({ ...c, memoryEnabled: checked }))}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/80 px-3 py-2">
                <span className="text-xs font-medium">FAQ Gap Mining</span>
                <Switch
                  checked={form.faqMiningEnabled}
                  onCheckedChange={(checked) =>
                    setForm((c) => ({ ...c, faqMiningEnabled: checked }))
                  }
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/80 px-3 py-2">
                <span className="text-xs font-medium">Include Citations</span>
                <Switch
                  checked={form.includeCitations}
                  onCheckedChange={(checked) =>
                    setForm((c) => ({ ...c, includeCitations: checked }))
                  }
                />
              </div>
            </div>

            <div>
              <Label>System prompt</Label>
              <Textarea
                value={form.systemPrompt}
                onChange={(e) => setForm((c) => ({ ...c, systemPrompt: e.target.value }))}
                className="min-h-24"
                placeholder="Instructions for this assistant..."
              />
            </div>

            <div className="rounded-xl border border-border/80 bg-background/50 p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Link2 className="h-3.5 w-3.5 text-primary-text" />
                Channel &amp; Audience Bindings
              </div>
              {bindingsDraft.length > 0 ? (
                <div className="space-y-1.5">
                  {bindingsDraft.map((b, idx) => (
                    <div
                      key={`${b.channelType ?? 'any'}-${b.priority ?? 0}-${String(b.audienceRules?.locale ?? '')}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-xs"
                    >
                      <span>
                        Channel: <strong>{b.channelType ?? 'Any'}</strong>
                        {typeof b.audienceRules?.locale === 'string'
                          ? ` · Locale: ${b.audienceRules.locale}`
                          : ''}
                        {` · Priority: ${b.priority ?? 0}`}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setBindingsDraft((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="type-caption text-muted-foreground">
                  No bindings configured yet (fallback assistant).
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_90px_auto]">
                <select
                  value={bindingChannel}
                  onChange={(e) => setBindingChannel(e.target.value as ConversationChannel | '')}
                  className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                  <option value="">Any channel</option>
                  {CONVERSATION_CHANNEL_VALUES.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
                <Input
                  value={bindingLocale}
                  onChange={(e) => setBindingLocale(e.target.value)}
                  placeholder="Locale (e.g. es)"
                  className="h-8 text-xs"
                />
                <Input
                  type="number"
                  value={bindingPriority}
                  onChange={(e) => setBindingPriority(Number(e.target.value) || 0)}
                  placeholder="Priority"
                  className="h-8 text-xs"
                />
                <Button type="button" size="xs" variant="secondary" onClick={addBinding}>
                  <Plus className="h-3 w-3" />
                  Add Rule
                </Button>
              </div>
            </div>

            <Button type="submit" disabled={saveMutation.isPending}>
              <Save className="h-3.5 w-3.5" />
              {saveMutation.isPending
                ? 'Saving...'
                : editingId
                  ? 'Update Assistant'
                  : 'Create Assistant'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
