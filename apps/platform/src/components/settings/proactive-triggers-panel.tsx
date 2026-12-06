import type { ProactiveTriggerDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, Globe, Megaphone, Plus, Zap } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Textarea } from '@/components/ui/textarea'
import { buildApiUrl } from '@/lib/api'
import { toast } from '@/stores/toast-store'

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return (await response.json()) as T
}

export function ProactiveTriggersPanel({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('Pricing page assist')
  const [urlIncludes, setUrlIncludes] = useState('/pricing')
  const [minSeconds, setMinSeconds] = useState('20')
  const [events, setEvents] = useState('')
  const [message, setMessage] = useState('Hi — can I help you compare plans?')
  const [delaySeconds, setDelaySeconds] = useState('0')

  const triggersQuery = useQuery({
    queryKey: ['proactive-triggers', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: () =>
      api<{ triggers: ProactiveTriggerDto[] }>(
        `/api/v1/workspaces/${workspaceId}/proactive-triggers`
      )
  })

  const createMutation = useMutation({
    mutationFn: () =>
      api(`/api/v1/workspaces/${workspaceId}/proactive-triggers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          enabled: true,
          priority: 100,
          rules: {
            urlIncludes: urlIncludes
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
            urlExcludes: [],
            minTimeOnPageSeconds: Number(minSeconds),
            events: events
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean),
            attributeEquals: {}
          },
          messageMarkdown: message,
          delaySeconds: Number(delaySeconds),
          oncePerContact: true
        })
      }),
    onSuccess: async () => {
      toast.success('Proactive trigger created', name)
      await queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
    },
    onError: (err) => toast.error('Failed to create trigger', err.message)
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    createMutation.mutate()
  }

  const triggers = triggersQuery.data?.triggers ?? []

  return (
    <PageShell>
      <PageHeader
        title="Proactive Widget Triggers"
        description="Server-evaluated URL, dwell-time, event, and attribute rules that engage visitors inside the web widget."
        badge={<Badge pill>Visitor Engagement</Badge>}
      />

      <PageContent maxWidth="lg">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-primary-text" /> New Trigger Rule
            </CardTitle>
            <CardDescription>
              Rules are additive: every configured predicate must match before the widget opens.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3.5 md:grid-cols-2" onSubmit={submit}>
              <div>
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <Label>URL contains</Label>
                <Input
                  value={urlIncludes}
                  onChange={(e) => setUrlIncludes(e.target.value)}
                  placeholder="/pricing, /checkout"
                />
              </div>
              <div>
                <Label>Minimum seconds on page</Label>
                <Input
                  type="number"
                  min="0"
                  value={minSeconds}
                  onChange={(e) => setMinSeconds(e.target.value)}
                />
              </div>
              <div>
                <Label>Required events</Label>
                <Input
                  value={events}
                  onChange={(e) => setEvents(e.target.value)}
                  placeholder="pricing_viewed, checkout_started"
                />
              </div>
              <div className="md:col-span-2">
                <Label>Greeting message</Label>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="min-h-20"
                  required
                />
              </div>
              <div>
                <Label>Additional delay seconds</Label>
                <Input
                  type="number"
                  min="0"
                  value={delaySeconds}
                  onChange={(e) => setDelaySeconds(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={createMutation.isPending}>
                  <Plus className="h-3.5 w-3.5" />
                  {createMutation.isPending ? 'Creating...' : 'Create trigger'}
                </Button>
              </div>
            </form>
            {createMutation.error ? (
              <p className="mt-3 text-xs text-destructive">{createMutation.error.message}</p>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
              Active Triggers
            </h2>
            <Badge pill>{triggers.length}</Badge>
          </div>

          {triggers.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-4 w-4" />}
              title="No proactive triggers yet"
              description="Create a rule above to greet visitors automatically on high-intent pages."
            />
          ) : (
            triggers.map((trigger) => (
              <Card key={trigger.id}>
                <CardContent className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-foreground">{trigger.name}</p>
                      <Badge dot pill tone={trigger.enabled ? 'success' : 'neutral'}>
                        {trigger.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </div>
                    <span className="font-mono type-micro text-subtle-foreground">
                      Priority {trigger.priority}
                    </span>
                  </div>

                  <p className="rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs text-foreground/90">
                    {trigger.messageMarkdown}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 type-caption text-muted-foreground">
                    <Badge>
                      <Globe className="h-3 w-3" />
                      URLs: {trigger.rules.urlIncludes.join(', ') || 'any'}
                    </Badge>
                    <Badge>
                      <Clock className="h-3 w-3" />
                      {trigger.rules.minTimeOnPageSeconds}s dwell
                    </Badge>
                    {trigger.rules.events.length > 0 ? (
                      <Badge tone="accent">
                        <Zap className="h-3 w-3" />
                        {trigger.rules.events.join(', ')}
                      </Badge>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </PageContent>
    </PageShell>
  )
}
