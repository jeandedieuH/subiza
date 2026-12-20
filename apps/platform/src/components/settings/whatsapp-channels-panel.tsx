import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { WhatsappConnectionSummaryDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, MessageCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { i18n } from '@/i18n'
import { buildApiUrl } from '@/lib/api'
import { toast } from '@/stores/toast-store'

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  const body = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    const status = response.status
    throw new Error(body.error ?? i18n._(msg`Request failed (${status})`))
  }
  return body
}

export function WhatsappChannelsPanel({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [name, setName] = useState('WhatsApp Support')
  const [accessToken, setAccessToken] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [businessAccountId, setBusinessAccountId] = useState('')
  const [verifyToken, setVerifyToken] = useState('')
  const [defaultTemplate, setDefaultTemplate] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [templatesByConn, setTemplatesByConn] = useState<
    Record<string, Array<{ name: string; status: string; language: string }>>
  >({})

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
      toast.success(t`WhatsApp channel connected`, name)
      setAccessToken('')
      setAppSecret('')
      setVerifyToken('')
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-connections', workspaceId] })
    },
    onError: (err) => toast.error(t`WhatsApp setup failed`, err.message)
  })

  const syncTemplatesMutation = useMutation({
    mutationFn: (connectionId: string) =>
      api<{ templates: Array<{ name: string; status: string; language: string }> }>(
        `/api/v1/workspaces/${workspaceId}/channels/whatsapp/${connectionId}/sync-templates`,
        { method: 'POST' }
      ),
    onSuccess: (res, connectionId) => {
      setTemplatesByConn((prev) => ({ ...prev, [connectionId]: res.templates ?? [] }))
      toast.success(t`Templates synced`, t`${res.templates?.length ?? 0} templates loaded.`)
    },
    onError: (err) => toast.error(t`Failed to sync templates`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (connectionId: string) =>
      api(`/api/v1/workspaces/${workspaceId}/channels/whatsapp/${connectionId}`, {
        method: 'DELETE'
      }),
    onSuccess: async () => {
      toast.info(t`WhatsApp channel removed`)
      await queryClient.invalidateQueries({ queryKey: ['whatsapp-connections', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to remove channel`, err.message)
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
            <Trans>
              Connect Meta webhook ingestion, media sync, 24-hour messaging windows, and approved
              template fallback.
            </Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3.5 md:grid-cols-2" onSubmit={submit}>
            <div>
              <Label>
                <Trans comment="Input label for the WhatsApp channel display name">Name</Trans>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <Label>
                <Trans>Phone number ID</Trans>
              </Label>
              <Input
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>
                <Trans>Business account ID</Trans>
              </Label>
              <Input
                value={businessAccountId}
                onChange={(e) => setBusinessAccountId(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>
                <Trans>Webhook verify token</Trans>
              </Label>
              <Input
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div>
              <Label>
                <Trans>Access token</Trans>
              </Label>
              <Input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                required
              />
            </div>
            <div>
              <Label>
                <Trans>App secret</Trans>
              </Label>
              <Input
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                required
              />
            </div>
            <div className="md:col-span-2">
              <Label>
                <Trans>Default approved template (outside 24h window)</Trans>
              </Label>
              <Input
                value={defaultTemplate}
                onChange={(e) => setDefaultTemplate(e.target.value)}
                placeholder="support_followup"
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" disabled={createMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                {createMutation.isPending ? (
                  <Trans comment="Submit button loading state while connecting WhatsApp">
                    Connecting...
                  </Trans>
                ) : (
                  <Trans>Connect WhatsApp</Trans>
                )}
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
          <CardTitle>
            <Trans>Connected WhatsApp Numbers</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>Paste the webhook URL below into your Meta App Dashboard configuration.</Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connections.length === 0 ? (
            <EmptyState
              icon={<MessageCircle className="h-4 w-4" />}
              title={t`No WhatsApp channels connected`}
              description={t`Add your Meta Cloud API credentials above to receive WhatsApp conversations in the unified inbox.`}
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
                      <Trans>
                        Phone <span className="font-mono">{connection.phoneNumberId}</span> ·
                        Business <span className="font-mono">{connection.businessAccountId}</span>
                      </Trans>
                    </p>
                    <p className="mt-1 truncate font-mono type-micro text-subtle-foreground">
                      {connection.webhookUrl}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={syncTemplatesMutation.isPending}
                      onClick={() => syncTemplatesMutation.mutate(connection.id)}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <Trans>Sync templates</Trans>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        void navigator.clipboard.writeText(connection.webhookUrl)
                        setCopiedId(connection.id)
                        toast.success(t`WhatsApp webhook URL copied`)
                        window.setTimeout(() => setCopiedId(null), 1600)
                      }}
                    >
                      {copiedId === connection.id ? (
                        <Check className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedId === connection.id ? (
                        <Trans comment="Label shown after copying WhatsApp webhook URL">
                          Copied
                        </Trans>
                      ) : (
                        <Trans>Copy webhook</Trans>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(connection.id)}
                      aria-label={t`Delete ${connection.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {(templatesByConn[connection.id]?.length ?? 0) > 0 ? (
                    <div className="w-full pt-1 text-xs text-muted-foreground">
                      <Trans>Synced templates:</Trans>{' '}
                      {(templatesByConn[connection.id] ?? [])
                        .map((tpl) => `${tpl.name} (${tpl.language}, ${tpl.status})`)
                        .join(' · ')}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
