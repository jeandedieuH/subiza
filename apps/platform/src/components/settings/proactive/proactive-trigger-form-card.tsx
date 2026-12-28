import { Trans, useLingui } from '@lingui/react/macro'
import type { ProactiveTriggerDto } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Megaphone, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { upsertProactiveTrigger } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface AttributeRow {
  id: string
  key: string
  rawValue: string
}

function parseScalarValue(raw: string): string | number | boolean {
  const trimmed = raw.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (trimmed !== '' && !Number.isNaN(Number(trimmed))) return Number(trimmed)
  return trimmed
}

function splitCommaList(value: string): string[] {
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}

export interface ProactiveTriggerFormCardProps {
  workspaceId: string
  editingTrigger?: ProactiveTriggerDto | null
  onCancelEdit?: () => void
  onSaved?: () => void
}

export function ProactiveTriggerFormCard({
  workspaceId,
  editingTrigger = null,
  onCancelEdit,
  onSaved
}: ProactiveTriggerFormCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()

  const [name, setName] = useState('Pricing page assist')
  const [enabled, setEnabled] = useState(true)
  const [priority, setPriority] = useState('100')
  const [urlIncludes, setUrlIncludes] = useState('/pricing')
  const [urlExcludes, setUrlExcludes] = useState('')
  const [minSeconds, setMinSeconds] = useState('15')
  const [delaySeconds, setDelaySeconds] = useState('0')
  const [events, setEvents] = useState('')
  const [oncePerContact, setOncePerContact] = useState(true)
  const [attributeRows, setAttributeRows] = useState<AttributeRow[]>([])
  const [message, setMessage] = useState('Hi — can I help you compare plans?')
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  useEffect(() => {
    if (editingTrigger) {
      setName(editingTrigger.name)
      setEnabled(editingTrigger.enabled)
      setPriority(String(editingTrigger.priority))
      setUrlIncludes(editingTrigger.rules.urlIncludes.join(', '))
      setUrlExcludes(editingTrigger.rules.urlExcludes.join(', '))
      setMinSeconds(String(editingTrigger.rules.minTimeOnPageSeconds))
      setDelaySeconds(String(editingTrigger.delaySeconds))
      setEvents(editingTrigger.rules.events.join(', '))
      setOncePerContact(editingTrigger.oncePerContact)
      setAttributeRows(
        Object.entries(editingTrigger.rules.attributeEquals).map(([key, value]) => ({
          id: crypto.randomUUID(),
          key,
          rawValue: String(value)
        }))
      )
      setMessage(editingTrigger.messageMarkdown)
    } else {
      setName('')
      setEnabled(true)
      setPriority('100')
      setUrlIncludes('/pricing')
      setUrlExcludes('')
      setMinSeconds('15')
      setDelaySeconds('0')
      setEvents('')
      setOncePerContact(true)
      setAttributeRows([])
      setMessage('Hi — can I help you compare plans?')
    }
  }, [editingTrigger])

  const saveMutation = useMutation({
    mutationFn: () => {
      const attributeEquals: Record<string, string | number | boolean> = {}
      for (const row of attributeRows) {
        const key = row.key.trim()
        if (!key || !row.rawValue.trim()) continue
        attributeEquals[key] = parseScalarValue(row.rawValue)
      }
      return upsertProactiveTrigger(
        workspaceId,
        {
          name: name.trim(),
          enabled,
          priority: Math.max(0, Math.min(10_000, Number(priority) || 100)),
          rules: {
            urlIncludes: splitCommaList(urlIncludes),
            urlExcludes: splitCommaList(urlExcludes),
            minTimeOnPageSeconds: Math.max(0, Math.min(3600, Number(minSeconds) || 0)),
            events: splitCommaList(events),
            attributeEquals
          },
          messageMarkdown: message.trim(),
          delaySeconds: Math.max(0, Math.min(3600, Number(delaySeconds) || 0)),
          oncePerContact
        },
        editingTrigger?.id
      )
    },
    onSuccess: async () => {
      toast.success(
        editingTrigger ? t`Proactive trigger updated` : t`Proactive trigger created`,
        name.trim()
      )
      await queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
      if (editingTrigger) {
        onCancelEdit?.()
      } else {
        setName('')
      }
      onSaved?.()
    },
    onError: (err) =>
      toast.error(
        editingTrigger ? t`Failed to update trigger` : t`Failed to create trigger`,
        err.message
      )
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim() || !message.trim()) return
    saveMutation.mutate()
  }

  const firstEvent = splitCommaList(events)[0] ?? 'pricing_viewed'
  const trackSnippet = `window.Subiza?.('track', '${firstEvent}')`

  function copyTrackSnippet() {
    void navigator.clipboard.writeText(trackSnippet)
    setCopiedSnippet(true)
    window.setTimeout(() => setCopiedSnippet(false), 1600)
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-primary-text" />
            {editingTrigger ? (
              <Trans>Edit Proactive Trigger</Trans>
            ) : (
              <Trans>New Proactive Trigger</Trans>
            )}
          </CardTitle>
          <CardDescription>
            <Trans>
              All configured conditions must match before the floating proactive bubble appears
              above the chat launcher.
            </Trans>
          </CardDescription>
        </div>
        {editingTrigger && onCancelEdit ? (
          <Button type="button" variant="ghost" size="xs" onClick={onCancelEdit}>
            <RotateCcw className="h-3 w-3" />
            <Trans comment="Cancel editing a proactive trigger">Cancel edit</Trans>
          </Button>
        ) : null}
      </CardHeader>

      <CardContent>
        <form className="space-y-4 text-xs" onSubmit={handleSubmit}>
          <div className="grid gap-3.5 md:grid-cols-3">
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="pt-name">
                <Trans comment="Input label for the proactive trigger name">Name</Trans>
              </Label>
              <Input
                id="pt-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t`e.g. Pricing page assist`}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-priority">
                <Trans>Priority (lower fires first)</Trans>
              </Label>
              <Input
                id="pt-priority"
                type="number"
                min={0}
                max={10000}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3.5 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pt-url-inc">
                <Trans>URL contains (match any)</Trans>
              </Label>
              <Input
                id="pt-url-inc"
                value={urlIncludes}
                onChange={(e) => setUrlIncludes(e.target.value)}
                placeholder="/pricing, /checkout"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-url-exc">
                <Trans>URL excludes (never fire on)</Trans>
              </Label>
              <Input
                id="pt-url-exc"
                value={urlExcludes}
                onChange={(e) => setUrlExcludes(e.target.value)}
                placeholder="/pricing/enterprise, /login"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-dwell">
                <Trans>Minimum seconds on page</Trans>
              </Label>
              <Input
                id="pt-dwell"
                type="number"
                min={0}
                max={3600}
                value={minSeconds}
                onChange={(e) => setMinSeconds(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pt-delay">
                <Trans>Display delay after match (seconds)</Trans>
              </Label>
              <Input
                id="pt-delay"
                type="number"
                min={0}
                max={3600}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(e.target.value)}
              />
            </div>
          </div>

          {/* Custom events + JS snippet */}
          <div className="space-y-1.5">
            <Label htmlFor="pt-events">
              <Trans>Required custom events (optional, comma-separated)</Trans>
            </Label>
            <Input
              id="pt-events"
              value={events}
              onChange={(e) => setEvents(e.target.value)}
              placeholder="pricing_viewed, checkout_started"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              <span>
                <Trans>
                  Emit custom events from your app with{' '}
                  <code className="font-mono text-foreground">{trackSnippet}</code>
                </Trans>
              </span>
              <button
                type="button"
                onClick={copyTrackSnippet}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-foreground hover:bg-accent"
              >
                {copiedSnippet ? (
                  <Check className="h-2.5 w-2.5 text-success" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
                <Trans comment="Copy JS track snippet button">Copy</Trans>
              </button>
            </div>
          </div>

          {/* Contact Attribute Equals */}
          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label>
                <Trans>Contact Attribute Matches (optional)</Trans>
              </Label>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() =>
                  setAttributeRows((prev) => [
                    ...prev,
                    { id: crypto.randomUUID(), key: 'plan', rawValue: 'starter' }
                  ])
                }
              >
                <Plus className="h-3 w-3" />
                <Trans>Add attribute</Trans>
              </Button>
            </div>
            {attributeRows.length === 0 ? (
              <p className="type-caption text-subtle-foreground">
                <Trans>
                  Match visitors by custom attributes passed to SubizaSettings.attributes or
                  Subiza(&apos;identify&apos;).
                </Trans>
              </p>
            ) : (
              <div className="space-y-2">
                {attributeRows.map((row, index) => (
                  <div key={row.id} className="flex items-center gap-2">
                    <Input
                      value={row.key}
                      onChange={(e) =>
                        setAttributeRows((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, key: e.target.value } : item
                          )
                        )
                      }
                      placeholder="plan"
                      className="h-8 flex-1 font-mono"
                    />
                    <span className="font-mono text-subtle-foreground">=</span>
                    <Input
                      value={row.rawValue}
                      onChange={(e) =>
                        setAttributeRows((prev) =>
                          prev.map((item, i) =>
                            i === index ? { ...item, rawValue: e.target.value } : item
                          )
                        )
                      }
                      placeholder="starter, true, or 42"
                      className="h-8 flex-1"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t`Remove attribute match`}
                      onClick={() => setAttributeRows((prev) => prev.filter((_, i) => i !== index))}
                      className="h-7 w-7 shrink-0 text-subtle-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Greeting message + Live Bubble Preview */}
          <div className="grid gap-3.5 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-1.5">
              <Label htmlFor="pt-message">
                <Trans>Greeting message</Trans>
              </Label>
              <Textarea
                id="pt-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="min-h-24"
                maxLength={1000}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>
                <Trans>Live Visitor Preview</Trans>
              </Label>
              <div className="flex min-h-24 flex-col items-end justify-end rounded-xl border border-border/80 bg-muted/35 p-3">
                <div className="relative flex max-w-64 items-start gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-xs text-foreground shadow-md">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                  <p className="flex-1 whitespace-pre-wrap leading-relaxed">
                    {message.trim() || t`Your proactive greeting appears here...`}
                  </p>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-subtle-foreground"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </div>
                <div className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-[11px] font-semibold text-primary-foreground shadow-sm">
                  <Trans comment="Preview widget launcher pill label">Chat with us</Trans>
                </div>
              </div>
            </div>
          </div>

          {/* Toggles + Submit */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <Switch id="pt-once" checked={oncePerContact} onCheckedChange={setOncePerContact} />
                <label htmlFor="pt-once" className="cursor-pointer text-foreground">
                  <Trans>Show once per visitor</Trans>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="pt-enabled" checked={enabled} onCheckedChange={setEnabled} />
                <label htmlFor="pt-enabled" className="cursor-pointer text-foreground">
                  <Trans comment="Toggle label indicating whether the proactive trigger is active">
                    Enabled
                  </Trans>
                </label>
              </div>
            </div>

            <Button
              type="submit"
              disabled={saveMutation.isPending || !name.trim() || !message.trim()}
            >
              {editingTrigger ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {saveMutation.isPending ? (
                <Trans comment="Submit button loading state while saving a proactive trigger">
                  Saving...
                </Trans>
              ) : editingTrigger ? (
                <Trans>Update trigger</Trans>
              ) : (
                <Trans>Create trigger</Trans>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
