import type { WhatsappConnectionSummaryDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, MessageCircle, Plus } from 'lucide-react'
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
      setAccessToken('')
      setAppSecret('')
      setVerifyToken('')
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-connections', workspaceId] })
    }
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    createMutation.mutate()
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4" /> WhatsApp Cloud API
          </CardTitle>
          <CardDescription>
            Connect Meta webhook ingestion, media sync, 24-hour windows, and approved template
            fallback.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 md:grid-cols-2" onSubmit={submit}>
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
                <Plus className="h-4 w-4" /> Connect WhatsApp
              </Button>
            </div>
          </form>
          {createMutation.error ? (
            <p className="mt-3 text-destructive text-sm">{createMutation.error.message}</p>
          ) : null}
        </CardContent>
      </Card>
      <div className="space-y-3">
        {(connectionsQuery.data?.connections ?? []).map((connection) => (
          <Card key={connection.id}>
            <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium">{connection.name}</p>
                  <Badge>{connection.status}</Badge>
                </div>
                <p className="mt-1 text-muted-foreground text-xs">
                  Phone {connection.phoneNumberId} · Business {connection.businessAccountId}
                </p>
                <p className="mt-1 font-mono text-xs text-subtle-foreground">
                  {connection.webhookUrl}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(connection.webhookUrl)
                  setCopiedId(connection.id)
                }}
              >
                <Copy className="h-4 w-4" />{' '}
                {copiedId === connection.id ? 'Copied' : 'Copy webhook'}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
