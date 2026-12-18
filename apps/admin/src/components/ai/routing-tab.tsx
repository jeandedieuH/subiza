import type {
  AiQuotaPolicy,
  AiRoutingSlots,
  AiSlotRouting,
  PlatformAiModelDto
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmReasonDialog } from '@/components/ui/confirm-reason-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  fetchAdminModels,
  fetchRoutingProfiles,
  saveRoutingProfile,
  triggerFleetReindex
} from '@/lib/admin-api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

const SCOPES = [
  { scope: 'global' as const, scopeKey: 'default', label: 'Global Default' },
  { scope: 'plan_tier' as const, scopeKey: 'free', label: 'Plan: Free' },
  { scope: 'plan_tier' as const, scopeKey: 'starter', label: 'Plan: Starter' },
  { scope: 'plan_tier' as const, scopeKey: 'growth', label: 'Plan: Growth' },
  { scope: 'plan_tier' as const, scopeKey: 'scale', label: 'Plan: Scale' },
  { scope: 'plan_tier' as const, scopeKey: 'enterprise', label: 'Plan: Enterprise' }
] as const

const CHAT_SLOTS = [
  {
    key: 'router' as const,
    title: 'Router Slot',
    description: 'Fast intent, urgency, and sentiment classification before retrieval.'
  },
  {
    key: 'support_agent' as const,
    title: 'Support Agent Slot',
    description: 'Autonomous customer reply generation with citations & MCP tool calls.'
  },
  {
    key: 'copilot' as const,
    title: 'Copilot Draft Slot',
    description: 'Human-agent draft assistance inside the inbox composer.'
  }
] as const

export function RoutingTab() {
  const queryClient = useQueryClient()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [slots, setSlots] = useState<AiRoutingSlots | null>(null)
  const [quota, setQuota] = useState<AiQuotaPolicy | null>(null)
  const [fallbackDraft, setFallbackDraft] = useState<Record<string, string>>({})
  const [confirmReindexOpen, setConfirmReindexOpen] = useState(false)

  const profilesQuery = useQuery({
    queryKey: ['admin-routing'],
    queryFn: fetchRoutingProfiles
  })
  const modelsQuery = useQuery({
    queryKey: ['admin-models'],
    queryFn: fetchAdminModels
  })

  const currentScope = SCOPES[selectedIndex] ?? SCOPES[0]
  const activeProfile = profilesQuery.data?.profiles.find(
    (p) => p.scope === currentScope.scope && p.scopeKey === currentScope.scopeKey
  )

  useEffect(() => {
    if (!activeProfile) return
    setSlots(structuredClone(activeProfile.slots))
    setQuota(structuredClone(activeProfile.quota))
  }, [activeProfile])

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!slots || !quota) throw new Error('Routing profile not loaded')
      return saveRoutingProfile({
        scope: currentScope.scope,
        scopeKey: currentScope.scopeKey,
        data: { slots, quota }
      })
    },
    onSuccess: async () => {
      toast.success(`Saved routing for ${currentScope.label}`, 'Propagated across all workers')
      await queryClient.invalidateQueries({ queryKey: ['admin-routing'] })
    },
    onError: (err) => toast.error('Failed to save routing', err.message)
  })

  const reindexMutation = useMutation({
    mutationFn: (reason: string) => triggerFleetReindex(reason),
    onSuccess: (res) => {
      toast.success('Fleet reindex queued', `Queued ${res.queuedWorkspaces} workspaces`)
    },
    onError: (err) => toast.error('Fleet reindex failed', err.message)
  })

  const models = modelsQuery.data?.models ?? []
  const chatModels = models.filter((m) => m.kind === 'chat' && m.status !== 'disabled')
  const embeddingModels = models.filter((m) => m.kind === 'embedding' && m.status !== 'disabled')

  function updateChatSlot(
    key: 'router' | 'support_agent' | 'copilot',
    patch: Partial<AiSlotRouting>
  ) {
    setSlots((prev) => (prev ? { ...prev, [key]: { ...prev[key], ...patch } } : prev))
  }

  function addFallback(slotKey: 'router' | 'support_agent' | 'copilot', modelRef: string) {
    if (!modelRef || !slots) return
    const current = slots[slotKey].fallbackModelRefs
    if (current.includes(modelRef) || slots[slotKey].primaryModelRef === modelRef) return
    updateChatSlot(slotKey, { fallbackModelRefs: [...current, modelRef] })
  }

  function removeFallback(slotKey: 'router' | 'support_agent' | 'copilot', modelRef: string) {
    if (!slots) return
    updateChatSlot(slotKey, {
      fallbackModelRefs: slots[slotKey].fallbackModelRefs.filter((m) => m !== modelRef)
    })
  }

  function renderModelOptions(list: PlatformAiModelDto[], currentValue: string) {
    const hasCurrent = list.some((m) => m.modelRef === currentValue)
    return (
      <>
        {!hasCurrent && currentValue ? (
          <option value={currentValue}>{currentValue} (custom)</option>
        ) : null}
        {list.map((m) => (
          <option key={m.id} value={m.modelRef}>
            {m.displayName} ({m.modelRef})
          </option>
        ))}
      </>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-border/80 bg-muted/60 p-1">
          {SCOPES.map((item, idx) => (
            <button
              key={`${item.scope}:${item.scopeKey}`}
              type="button"
              onClick={() => setSelectedIndex(idx)}
              className={cn(
                'cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                idx === selectedIndex
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Button onClick={() => saveMutation.mutate()} disabled={!slots || saveMutation.isPending}>
          <Save className="h-3.5 w-3.5" />
          {saveMutation.isPending ? 'Publishing...' : `Publish ${currentScope.label}`}
        </Button>
      </div>

      {slots ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-3">
            {CHAT_SLOTS.map(({ key, title, description }) => {
              const slot = slots[key]
              const nextFallback = fallbackDraft[key] ?? chatModels[0]?.modelRef ?? ''
              return (
                <Card key={key}>
                  <CardHeader>
                    <CardTitle>{title}</CardTitle>
                    <CardDescription>{description}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <Label>Primary Model</Label>
                      <Select
                        value={slot.primaryModelRef}
                        onChange={(e) => updateChatSlot(key, { primaryModelRef: e.target.value })}
                      >
                        {renderModelOptions(chatModels, slot.primaryModelRef)}
                      </Select>
                    </div>

                    <div>
                      <Label>Ordered Fallbacks</Label>
                      <div className="space-y-1.5">
                        {slot.fallbackModelRefs.map((ref, idx) => (
                          <div
                            key={ref}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-background/60 px-2.5 py-1.5 text-xs"
                          >
                            <span className="truncate font-mono">
                              {idx + 1}. {ref}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeFallback(key, ref)}
                              className="cursor-pointer text-subtle-foreground hover:text-destructive"
                              aria-label={`Remove ${ref}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <div className="flex gap-1.5">
                          <Select
                            value={nextFallback}
                            onChange={(e) =>
                              setFallbackDraft((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            className="text-xs"
                          >
                            {renderModelOptions(chatModels, nextFallback)}
                          </Select>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => addFallback(key, nextFallback)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border/70 bg-background/50 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">Canary Rollout</span>
                        <Badge pill tone={slot.canaryPercent > 0 ? 'accent' : 'neutral'}>
                          {slot.canaryPercent}%
                        </Badge>
                      </div>
                      <Select
                        value={slot.canaryModelRef ?? ''}
                        onChange={(e) =>
                          updateChatSlot(key, { canaryModelRef: e.target.value || null })
                        }
                      >
                        <option value="">No canary model</option>
                        {renderModelOptions(chatModels, slot.canaryModelRef ?? '')}
                      </Select>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={slot.canaryPercent}
                        onChange={(e) =>
                          updateChatSlot(key, { canaryPercent: Number(e.target.value) })
                        }
                        className="w-full accent-[var(--primary)] cursor-pointer"
                        aria-label={`${title} canary percentage`}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <Label>Temp</Label>
                        <Input
                          type="number"
                          min={0}
                          max={2}
                          step={0.1}
                          value={slot.temperature}
                          onChange={(e) =>
                            updateChatSlot(key, { temperature: Number(e.target.value) })
                          }
                          className="font-mono text-xs"
                        />
                      </div>
                      <div>
                        <Label>Max Tokens</Label>
                        <Input
                          type="number"
                          min={64}
                          max={32000}
                          step={100}
                          value={slot.maxOutputTokens}
                          onChange={(e) =>
                            updateChatSlot(key, { maxOutputTokens: Number(e.target.value) })
                          }
                          className="font-mono text-xs"
                        />
                      </div>
                      <div>
                        <Label>Timeout (ms)</Label>
                        <Input
                          type="number"
                          min={1000}
                          max={120000}
                          step={1000}
                          value={slot.timeoutMs}
                          onChange={(e) =>
                            updateChatSlot(key, { timeoutMs: Number(e.target.value) })
                          }
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Knowledge Base Embeddings Slot</CardTitle>
                  <CardDescription>
                    Controls vector generation for semantic KB search across Cloud workspaces.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setConfirmReindexOpen(true)}
                  disabled={reindexMutation.isPending}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Trigger Fleet Reindex
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Embedding Model</Label>
                  <Select
                    value={slots.embedding.primaryModelRef}
                    onChange={(e) =>
                      setSlots((prev) =>
                        prev
                          ? {
                              ...prev,
                              embedding: { ...prev.embedding, primaryModelRef: e.target.value }
                            }
                          : prev
                      )
                    }
                  >
                    {renderModelOptions(embeddingModels, slots.embedding.primaryModelRef)}
                  </Select>
                </div>
                <div>
                  <Label>Dimensions</Label>
                  <Select
                    value={slots.embedding.dimensions}
                    onChange={(e) =>
                      setSlots((prev) =>
                        prev
                          ? {
                              ...prev,
                              embedding: {
                                ...prev.embedding,
                                dimensions: Number(e.target.value) as 768 | 1024 | 1536 | 3072
                              }
                            }
                          : prev
                      )
                    }
                  >
                    {[768, 1024, 1536, 3072].map((d) => (
                      <option key={d} value={d}>
                        {d} dimensions
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning-subtle/40 px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Changing the embedding model or dimensions requires reindexing existing KB chunks
                  (zero-downtime progressive cutover via pg-boss).
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ConfirmReasonDialog
        open={confirmReindexOpen}
        onClose={() => setConfirmReindexOpen(false)}
        onConfirm={(reason) => reindexMutation.mutate(reason)}
        title="Queue Fleet-Wide KB Reindex?"
        description="This queues a zero-downtime kb_reindex_job for every workspace using the active managed embedding model."
        confirmLabel="Queue Fleet Reindex"
        tone="primary"
        isPending={reindexMutation.isPending}
      />
    </div>
  )
}
