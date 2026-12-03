import type { ProactiveTriggerDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Megaphone, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', ...init })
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
      await queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
    }
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    createMutation.mutate()
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="font-semibold text-2xl">Proactive Widget Triggers</h1>
          <p className="mt-1 text-muted-foreground text-sm">
            Server-evaluated URL, dwell-time, event, and attribute rules that open the widget with a
            targeted message.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="h-4 w-4" /> New trigger
            </CardTitle>
            <CardDescription>
              Rules are additive: every configured predicate must match before the widget opens.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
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
                <Label>Message</Label>
                <Input value={message} onChange={(e) => setMessage(e.target.value)} required />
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
                  <Plus className="h-4 w-4" /> Create trigger
                </Button>
              </div>
            </form>
            {createMutation.error ? (
              <p className="mt-3 text-destructive text-sm">{createMutation.error.message}</p>
            ) : null}
          </CardContent>
        </Card>
        <div className="space-y-3">
          {(triggersQuery.data?.triggers ?? []).map((trigger) => (
            <Card key={trigger.id}>
              <CardContent className="p-4">
                <div className="flex items-center gap-2">
                  <p className="font-medium">{trigger.name}</p>
                  <Badge>{trigger.enabled ? 'enabled' : 'disabled'}</Badge>
                </div>
                <p className="mt-2 text-sm">{trigger.messageMarkdown}</p>
                <p className="mt-2 text-muted-foreground text-xs">
                  URLs: {trigger.rules.urlIncludes.join(', ') || 'any'} ·{' '}
                  {trigger.rules.minTimeOnPageSeconds}s dwell · priority {trigger.priority}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}
