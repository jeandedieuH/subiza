import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Plus, Radio, RefreshCw, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { buildApiUrl } from '@/lib/api'
import { toast } from '@/stores/toast-store'

type OmnichannelProvider =
  'instagram' | 'facebook_messenger' | 'telegram' | 'twilio_sms' | 'api_channel'

interface OmnichannelConnectionSummary {
  id: string
  provider: OmnichannelProvider
  name: string
  status: string
  webhookUrl: string
  createdSecrets?: Record<string, string>
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(buildApiUrl(path), { credentials: 'include', ...init })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    throw new Error(body.error ?? `Request failed (${res.status})`)
  }
  return body
}

export function OmnichannelChannelsPanel({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [provider, setProvider] = useState<OmnichannelProvider>('instagram')
  const [name, setName] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [pageId, setPageId] = useState('')
  const [verifyToken, setVerifyToken] = useState('')
  const [botToken, setBotToken] = useState('')
  const [accountSid, setAccountSid] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [fromNumber, setFromNumber] = useState('')
  const [callbackUrl, setCallbackUrl] = useState('')
  const [createdBanner, setCreatedBanner] = useState<{
    name: string
    webhookUrl: string
    secrets: Record<string, string>
  } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: ['omnichannel-connections', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: () =>
      apiJson<{ connections: OmnichannelConnectionSummary[] }>(
        `/api/v1/workspaces/${workspaceId}/channels/omnichannel`
      )
  })

  function buildConfig() {
    if (provider === 'instagram' || provider === 'facebook_messenger') {
      return {
        provider,
        accessToken: accessToken.trim(),
        appSecret: appSecret.trim(),
        pageId: pageId.trim(),
        webhookVerifyToken: verifyToken.trim()
      }
    }
    if (provider === 'telegram') {
      return {
        provider,
        botToken: botToken.trim()
      }
    }
    if (provider === 'twilio_sms') {
      return {
        provider,
        accountSid: accountSid.trim(),
        authToken: authToken.trim(),
        fromNumber: fromNumber.trim()
      }
    }
    return {
      provider,
      callbackUrl: callbackUrl.trim()
    }
  }

  const createMutation = useMutation({
    mutationFn: () =>
      apiJson<{ connection: OmnichannelConnectionSummary }>(
        `/api/v1/workspaces/${workspaceId}/channels/omnichannel`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            provider,
            name: name.trim(),
            config: buildConfig()
          })
        }
      ),
    onSuccess: async (res) => {
      toast.success(t`Channel connected`, res.connection.name)
      setCreatedBanner({
        name: res.connection.name,
        webhookUrl: res.connection.webhookUrl,
        secrets: res.connection.createdSecrets ?? {}
      })
      setName('')
      setAccessToken('')
      setAppSecret('')
      setBotToken('')
      setAuthToken('')
      await queryClient.invalidateQueries({ queryKey: ['omnichannel-connections', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to connect channel`, err.message)
  })

  const testMutation = useMutation({
    mutationFn: (connectionId: string) =>
      apiJson<{ ok: boolean; error?: string }>(
        `/api/v1/workspaces/${workspaceId}/channels/omnichannel/${connectionId}/test`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      if (res.ok) toast.success(t`Connection verified`)
      else toast.error(t`Connection test failed`, res.error ?? '')
    },
    onError: (err) => toast.error(t`Connection test failed`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (connectionId: string) =>
      apiJson<{ deleted: boolean }>(
        `/api/v1/workspaces/${workspaceId}/channels/omnichannel/${connectionId}`,
        { method: 'DELETE' }
      ),
    onSuccess: async () => {
      toast.info(t`Channel removed`)
      await queryClient.invalidateQueries({ queryKey: ['omnichannel-connections', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to remove channel`, err.message)
  })

  function copyText(key: string, value: string) {
    void navigator.clipboard.writeText(value)
    setCopiedKey(key)
    toast.success(t`Copied to clipboard`)
    window.setTimeout(() => setCopiedKey(null), 1500)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    createMutation.mutate()
  }

  const connections = listQuery.data?.connections ?? []

  return (
    <div className="space-y-5">
      {createdBanner ? (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              <Trans>Save these webhook credentials now</Trans> — {createdBanner.name}
            </CardTitle>
            <CardDescription className="text-xs">
              <Trans>Generated signing secrets are only shown once after creation.</Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5">
              <span className="text-muted-foreground">Webhook URL:</span>
              <code className="flex-1 truncate font-mono">{createdBanner.webhookUrl}</code>
              <button
                type="button"
                onClick={() => copyText('banner-url', createdBanner.webhookUrl)}
                className="inline-flex items-center gap-1 text-primary-text hover:underline"
              >
                {copiedKey === 'banner-url' ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedKey === 'banner-url' ? t`Copied` : t`Copy`}
              </button>
            </div>
            {Object.entries(createdBanner.secrets).map(([k, val]) => (
              <div
                key={k}
                className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5"
              >
                <span className="font-mono text-muted-foreground">{k}:</span>
                <code className="flex-1 truncate font-mono">{val}</code>
                <button
                  type="button"
                  onClick={() => copyText(`banner-${k}`, val)}
                  className="inline-flex items-center gap-1 text-primary-text hover:underline"
                >
                  {copiedKey === `banner-${k}` ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedKey === `banner-${k}` ? t`Copied` : t`Copy`}
                </button>
              </div>
            ))}
            <Button type="button" variant="ghost" size="xs" onClick={() => setCreatedBanner(null)}>
              <Trans>Dismiss</Trans>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-primary-text" />
            <Trans>Connect Social, SMS &amp; API Channel</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>
              Connect Instagram DMs, Facebook Messenger, Telegram bots, Twilio SMS, or a custom
              webhook API channel.
            </Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3.5 md:grid-cols-2" onSubmit={handleSubmit}>
            <div>
              <Label>
                <Trans>Provider</Trans>
              </Label>
              <Select
                value={provider}
                onChange={(e) => setProvider(e.target.value as OmnichannelProvider)}
              >
                <option value="instagram">Instagram DM</option>
                <option value="facebook_messenger">Facebook Messenger</option>
                <option value="telegram">Telegram Bot</option>
                <option value="twilio_sms">Twilio SMS</option>
                <option value="api_channel">Custom API Channel</option>
              </Select>
            </div>
            <div>
              <Label>
                <Trans>Connection Name</Trans>
              </Label>
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t`Main channel`}
              />
            </div>

            {provider === 'instagram' || provider === 'facebook_messenger' ? (
              <>
                <div>
                  <Label>
                    <Trans>Page / IG Account ID</Trans>
                  </Label>
                  <Input required value={pageId} onChange={(e) => setPageId(e.target.value)} />
                </div>
                <div>
                  <Label>
                    <Trans>Webhook Verify Token</Trans>
                  </Label>
                  <Input
                    required
                    minLength={8}
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                  />
                </div>
                <div>
                  <Label>
                    <Trans>Access Token</Trans>
                  </Label>
                  <Input
                    required
                    type="password"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                  />
                </div>
                <div>
                  <Label>
                    <Trans>App Secret</Trans>
                  </Label>
                  <Input
                    required
                    type="password"
                    value={appSecret}
                    onChange={(e) => setAppSecret(e.target.value)}
                  />
                </div>
              </>
            ) : null}

            {provider === 'telegram' ? (
              <div className="md:col-span-2">
                <Label>
                  <Trans>Bot Token</Trans>
                </Label>
                <Input
                  required
                  type="password"
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                />
              </div>
            ) : null}

            {provider === 'twilio_sms' ? (
              <>
                <div>
                  <Label>
                    <Trans>Account SID</Trans>
                  </Label>
                  <Input
                    required
                    value={accountSid}
                    onChange={(e) => setAccountSid(e.target.value)}
                    placeholder="AC..."
                  />
                </div>
                <div>
                  <Label>
                    <Trans>Auth Token</Trans>
                  </Label>
                  <Input
                    required
                    type="password"
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                  />
                </div>
                <div className="md:col-span-2">
                  <Label>
                    <Trans>From Number (E.164)</Trans>
                  </Label>
                  <Input
                    required
                    value={fromNumber}
                    onChange={(e) => setFromNumber(e.target.value)}
                    placeholder="+15551234567"
                  />
                </div>
              </>
            ) : null}

            {provider === 'api_channel' ? (
              <div className="md:col-span-2">
                <Label>
                  <Trans>Outbound Callback URL</Trans>
                </Label>
                <Input
                  required
                  type="url"
                  value={callbackUrl}
                  onChange={(e) => setCallbackUrl(e.target.value)}
                  placeholder="https://example.com/webhooks/subiza"
                />
              </div>
            ) : null}

            <div className="md:col-span-2">
              <Button type="submit" disabled={!workspaceId || createMutation.isPending}>
                <Plus className="h-3.5 w-3.5" />
                <Trans>Connect Channel</Trans>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <Trans>Connected Omnichannel Bridges</Trans>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {connections.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-4 w-4" />}
              title={t`No omnichannel connections yet`}
              description={t`Connect Instagram, Messenger, Telegram, Twilio SMS, or a custom API channel above.`}
            />
          ) : (
            <div className="space-y-3">
              {connections.map((conn) => (
                <div
                  key={conn.id}
                  className="flex flex-col gap-3 rounded-xl border border-border/80 bg-background/60 p-4 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">{conn.name}</span>
                      <Badge pill tone="accent">
                        {conn.provider}
                      </Badge>
                      <Badge dot pill tone="success">
                        {conn.status}
                      </Badge>
                    </div>
                    <p className="mt-1 truncate font-mono type-micro text-subtle-foreground">
                      {conn.webhookUrl}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={testMutation.isPending}
                      onClick={() => testMutation.mutate(conn.id)}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <Trans>Test</Trans>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => copyText(conn.id, conn.webhookUrl)}
                    >
                      {copiedKey === conn.id ? (
                        <Check className="h-3 w-3 text-success" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedKey === conn.id ? t`Copied` : t`Copy webhook`}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(conn.id)}
                      aria-label={t`Delete ${conn.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
