import type { WhatsappConnectionSummaryDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, MessageCircle, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { buildApiUrl } from '@/lib/api'
import { toast } from '@/stores/toast-store'

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return (await response.json()) as T
}

export function WhatsappChannelsPanel({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('WhatsApp Support')
  const [accessToken, setAccessToken] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [businessAccountId, setBusinessAccountId] = useState('')
  const [verifyToken, setVerifyToken] = useState('')
  const [defaultTemplate, setDefaultTemplate] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const connectionsQuery = useQuery({
    queryKey: ['whatsapp-connections', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: () =>
      api<{ connections: WhatsappConnectionSummaryDto[] }>(
        `/api/v1/workspaces/${workspaceId}/channels/whatsapp`
      )
  })

  const createMutation = useMutation({
    mutationFn: () =>
      api(`/api/v1/workspaces/${workspaceId}/channels/whatsapp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          config: {
            accessToken,
            appSecret,
            phoneNumberId,
            businessAccountId,
            webhookVerifyToken: verifyToken,
            apiVersion: 'v22.0',
            apiBaseUrl: 'https://graph.facebook.com',
            defaultTemplateLanguage: 'en_US',
            ...(defaultTemplate ? { defaultTemplateName: defaultTemplate } : {})
          }
        })
      }),
    onSuccess: async () => {
      toast.success('WhatsApp channel connected', name)
      setAccessToken('')
      setAppSecret('')
      setVerifyToken('')
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-connections', workspaceId] })
    },
    onError: (err) => toast.error('WhatsApp setup failed', err.message)
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    createMutation.mutate()
  }

  const connections = connectionsQuery.data?.connections ?? []

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-success" /> WhatsApp Cloud API
          </CardTitle>
          <CardDescription>
            Connect Meta webhook ingestion, media sync, 24-hour messaging windows, and approved
            template fallback.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3.5 md:grid-cols-2" onSubmit={submit}>
            <div>
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label>Phone number ID</Label>
              <Input
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>Business account ID</Label>
              <Input
                value={businessAccountId}
                onChange={(e) => setBusinessAccountId(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>Webhook verify token</Label>
              <Input
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div>
              <Label>Access token</Label>
              <Input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>App secret</Label>
              <Input
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                required
              />
            </div>
            <div className="md:col-span-2">
              <Label>Default approved template (outside 24h window)</Label>
              <Input
                value={defaultTemplate}
                onChange={(e) => setDefaultTemplate(e.target.value)}
                placeholder="support_followup"
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                {createMutation.isPending ? 'Connecting...' : 'Connect WhatsApp'}
              </Button>
            </div>
          </form>
          {createMutation.error ? (
            <p className="mt-3 text-xs text-destructive">{createMutation.error.message}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Connected WhatsApp Numbers</CardTitle>
          <CardDescription>
            Paste the webhook URL below into your Meta App Dashboard configuration.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connections.length === 0 ? (
            <EmptyState
              icon={<MessageCircle className="h-4 w-4" />}
              title="No WhatsApp channels connected"
              description="Add your Meta Cloud API credentials above to receive WhatsApp conversations in the unified inbox."
            />
          ) : (
            <div className="space-y-3">
              {connections.map((connection) => (
                <div
                  key={connection.id}
                  className="flex flex-col gap-3 rounded-xl border border-border/80 bg-background/60 p-4 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-foreground">{connection.name}</p>
                      <Badge dot pill tone="success">
                        {connection.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Phone <span className="font-mono">{connection.phoneNumberId}</span> · Business{' '}
                      <span className="font-mono">{connection.businessAccountId}</span>
                    </p>
                    <p className="mt-1 truncate font-mono type-micro text-subtle-foreground">
                      {connection.webhookUrl}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(connection.webhookUrl)
                      setCopiedId(connection.id)
                      toast.success('WhatsApp webhook URL copied')
                      window.setTimeout(() => setCopiedId(null), 1600)
                    }}
                  >
                    {copiedId === connection.id ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === connection.id ? 'Copied' : 'Copy webhook'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
