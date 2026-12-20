import { Trans, useLingui } from '@lingui/react/macro'
import { EMAIL_WEBHOOK_PROVIDER_VALUES, type EmailWebhookProvider } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Mail, Plus, RefreshCw, Server, Trash2, Webhook } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  buildApiUrl,
  createEmailConnection,
  deleteEmailConnection,
  emailOAuthStartUrl,
  fetchEmailConnections
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

export function EmailChannelsPanel({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'email_webhook' | 'email_imap_smtp'>('email_webhook')
  const [name, setName] = useState('')
  const [fromName, setFromName] = useState('Support Team')
  const [fromEmail, setFromEmail] = useState('')
  const [replyDomain, setReplyDomain] = useState('')
  const [webhookProvider, setWebhookProvider] = useState<EmailWebhookProvider>('resend')
  const [apiKey, setApiKey] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [mailgunDomain, setMailgunDomain] = useState('')
  const [apiBaseUrl, setApiBaseUrl] = useState('')

  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('587')
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPass, setSmtpPass] = useState('')
  const [imapHost, setImapHost] = useState('')
  const [imapPort, setImapPort] = useState('993')
  const [imapUser, setImapUser] = useState('')
  const [imapPass, setImapPass] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const connectionsQuery = useQuery({
    queryKey: ['email-connections', workspaceId],
    queryFn: () => fetchEmailConnections(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const status = params.get('emailOauth')
    if (status === 'connected') {
      toast.success(t`Mailbox connected via OAuth`)
      void queryClient.invalidateQueries({ queryKey: ['email-connections', workspaceId] })
    } else if (status === 'error') {
      toast.error(t`Email OAuth failed`, params.get('reason') ?? t`Please try again.`)
    }
  }, [queryClient, workspaceId, t])

  const createMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error(t`Workspace not selected`)
      if (mode === 'email_webhook') {
        return createEmailConnection({
          workspaceId,
          data: {
            provider: 'email_webhook',
            name: name.trim(),
            config: {
              webhookProvider,
              fromName: fromName.trim(),
              fromEmail: fromEmail.trim(),
              replyDomain: replyDomain.trim(),
              apiKey: apiKey.trim(),
              webhookSecret: webhookSecret.trim(),
              ...(mailgunDomain.trim() ? { mailgunDomain: mailgunDomain.trim() } : {}),
              ...(apiBaseUrl.trim() ? { apiBaseUrl: apiBaseUrl.trim() } : {})
            }
          }
        })
      }
      return createEmailConnection({
        workspaceId,
        data: {
          provider: 'email_imap_smtp',
          name: name.trim(),
          config: {
            fromName: fromName.trim(),
            fromEmail: fromEmail.trim(),
            replyDomain: replyDomain.trim(),
            smtpHost: smtpHost.trim(),
            smtpPort: Number(smtpPort),
            smtpSecure: Number(smtpPort) === 465,
            smtpUser: smtpUser.trim(),
            smtpPass,
            imapHost: imapHost.trim(),
            imapPort: Number(imapPort),
            imapSecure: Number(imapPort) === 993,
            imapUser: imapUser.trim(),
            imapPass,
            imapMailbox: 'INBOX',
            pollIntervalSeconds: 30
          }
        }
      })
    },
    onSuccess: async () => {
      toast.success(t`Email connection saved`, name.trim())
      setName('')
      setApiKey('')
      setWebhookSecret('')
      setSmtpPass('')
      setImapPass('')
      await queryClient.invalidateQueries({ queryKey: ['email-connections', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to save email channel`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (connectionId: string) =>
      deleteEmailConnection({ workspaceId: workspaceId ?? '', connectionId }),
    onSuccess: async () => {
      toast.info(t`Email connection removed`)
      await queryClient.invalidateQueries({ queryKey: ['email-connections', workspaceId] })
    }
  })

  const testMutation = useMutation({
    mutationFn: async (connectionId: string) => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/channels/email/${connectionId}/test`),
        { method: 'POST', credentials: 'include' }
      )
      const body = (await res.json().catch(() => ({}))) as {
        connected?: boolean
        message?: string
        error?: string
      }
      if (!res.ok) throw new Error(body.error ?? t`Connection test failed`)
      return body
    },
    onSuccess: (res) => {
      if (res.connected) toast.success(t`Email connection verified`, res.message ?? '')
      else toast.error(t`Email connection failed`, res.message ?? '')
    },
    onError: (err) => toast.error(t`Email connection test failed`, err.message)
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    createMutation.mutate()
  }

  function copyWebhookUrl(id: string, url: string) {
    void navigator.clipboard.writeText(url)
    setCopiedId(id)
    toast.success(t`Webhook URL copied`)
    window.setTimeout(() => setCopiedId(null), 1500)
  }

  const connections = connectionsQuery.data?.connections ?? []

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>
                <Trans>Add Email Connection</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>
                  Connect Resend, Postmark, Mailgun, SES, Emailit webhooks, or self-hosted
                  IMAP/SMTP. Credentials are encrypted per-workspace with AES-256-GCM.
                </Trans>
              </CardDescription>
            </div>
            <Badge dot pill tone="accent">
              <Trans>AES-256-GCM Encrypted</Trans>
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-xl border border-border/80 bg-background/60 p-3.5">
            <p className="text-xs font-semibold text-foreground">
              <Trans>Recommended mailbox OAuth</Trans>
            </p>
            <p className="mt-1 type-caption text-muted-foreground">
              <Trans>
                Gmail and Microsoft 365 use provider consent, encrypted refresh tokens, and
                automatic token rotation.
              </Trans>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(['gmail', 'microsoft'] as const).map((provider) => (
                <Button
                  key={provider}
                  type="button"
                  variant="secondary"
                  disabled={!workspaceId}
                  onClick={() => {
                    if (!workspaceId) return
                    window.location.href = emailOAuthStartUrl(workspaceId, provider)
                  }}
                >
                  <Mail className="h-3.5 w-3.5" />
                  {provider === 'gmail' ? (
                    <Trans>Connect Gmail</Trans>
                  ) : (
                    <Trans>Connect Microsoft 365</Trans>
                  )}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('email_webhook')}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition-colors',
                mode === 'email_webhook'
                  ? 'border-primary/50 bg-primary-subtle/50'
                  : 'border-border/80 bg-background/60 hover:bg-accent/50'
              )}
            >
              <Webhook className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />
              <div>
                <p className="text-xs font-semibold text-foreground">
                  <Trans>Webhook &amp; API Provider</Trans>
                </p>
                <p className="mt-0.5 type-caption text-muted-foreground">
                  Resend, Postmark, Mailgun, SES, or Emailit
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setMode('email_imap_smtp')}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition-colors',
                mode === 'email_imap_smtp'
                  ? 'border-primary/50 bg-primary-subtle/50'
                  : 'border-border/80 bg-background/60 hover:bg-accent/50'
              )}
            >
              <Server className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />
              <div>
                <p className="text-xs font-semibold text-foreground">
                  <Trans>Self-Hosted IMAP / SMTP</Trans>
                </p>
                <p className="mt-0.5 type-caption text-muted-foreground">
                  <Trans>Connect any standard mailbox server directly</Trans>
                </p>
              </div>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="conn-name">
                  <Trans>Connection Name</Trans>
                </Label>
                <Input
                  id="conn-name"
                  required
                  placeholder={t`Primary Support Email`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="conn-from-name">
                  <Trans>Sender Display Name</Trans>
                </Label>
                <Input
                  id="conn-from-name"
                  required
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="conn-from-email">
                  <Trans>From Email</Trans>
                </Label>
                <Input
                  id="conn-from-email"
                  type="email"
                  required
                  placeholder="support@acme.com"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="conn-reply-domain">
                  <Trans>Reply Subaddress Domain</Trans>
                </Label>
                <Input
                  id="conn-reply-domain"
                  required
                  placeholder="inbound.acme.com"
                  value={replyDomain}
                  onChange={(e) => setReplyDomain(e.target.value)}
                />
              </div>
            </div>

            {mode === 'email_webhook' ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="conn-provider">
                    <Trans comment="Select label for the email webhook provider">Provider</Trans>
                  </Label>
                  <Select
                    id="conn-provider"
                    value={webhookProvider}
                    onChange={(e) => setWebhookProvider(e.target.value as EmailWebhookProvider)}
                  >
                    {EMAIL_WEBHOOK_PROVIDER_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="conn-api-key">
                    <Trans>API Key</Trans>
                  </Label>
                  <Input
                    id="conn-api-key"
                    type="password"
                    required
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="conn-webhook-secret">
                    <Trans>Webhook Signing Secret</Trans>
                  </Label>
                  <Input
                    id="conn-webhook-secret"
                    type="password"
                    required
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                  />
                </div>
                {webhookProvider === 'mailgun' ? (
                  <div>
                    <Label htmlFor="conn-mailgun-domain">
                      <Trans>Mailgun Domain</Trans>
                    </Label>
                    <Input
                      id="conn-mailgun-domain"
                      placeholder="mg.acme.com"
                      value={mailgunDomain}
                      onChange={(e) => setMailgunDomain(e.target.value)}
                    />
                  </div>
                ) : null}
                <div>
                  <Label htmlFor="conn-api-base-url">
                    <Trans>Custom API Base URL (optional)</Trans>
                  </Label>
                  <Input
                    id="conn-api-base-url"
                    type="url"
                    placeholder="https://api.example.com"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <Label htmlFor="smtp-host">
                    <Trans>SMTP Host</Trans>
                  </Label>
                  <Input
                    id="smtp-host"
                    required
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="smtp-port">
                    <Trans>SMTP Port</Trans>
                  </Label>
                  <Input
                    id="smtp-port"
                    type="number"
                    required
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="smtp-user">
                    <Trans>SMTP User</Trans>
                  </Label>
                  <Input
                    id="smtp-user"
                    required
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="smtp-pass">
                    <Trans>SMTP Password</Trans>
                  </Label>
                  <Input
                    id="smtp-pass"
                    type="password"
                    required
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="imap-host">
                    <Trans>IMAP Host</Trans>
                  </Label>
                  <Input
                    id="imap-host"
                    required
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="imap-port">
                    <Trans>IMAP Port</Trans>
                  </Label>
                  <Input
                    id="imap-port"
                    type="number"
                    required
                    value={imapPort}
                    onChange={(e) => setImapPort(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="imap-user">
                    <Trans>IMAP User</Trans>
                  </Label>
                  <Input
                    id="imap-user"
                    required
                    value={imapUser}
                    onChange={(e) => setImapUser(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="imap-pass">
                    <Trans>IMAP Password</Trans>
                  </Label>
                  <Input
                    id="imap-pass"
                    type="password"
                    required
                    value={imapPass}
                    onChange={(e) => setImapPass(e.target.value)}
                  />
                </div>
              </div>
            )}

            {createMutation.error ? (
              <p className="text-xs text-destructive">{createMutation.error.message}</p>
            ) : null}

            <Button type="submit" size="md" disabled={!workspaceId || createMutation.isPending}>
              <Plus className="h-3.5 w-3.5" />
              {createMutation.isPending ? (
                <Trans comment="Submit button loading state while saving email connection">
                  Saving...
                </Trans>
              ) : (
                <Trans>Save Email Connection</Trans>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <Trans>Configured Email Connections</Trans>
          </CardTitle>
          <CardDescription>
            <Trans>Active inbound and outbound email channels for this workspace.</Trans>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connections.length === 0 ? (
            <EmptyState
              icon={<Mail className="h-4 w-4" />}
              title={t`No email connections configured`}
              description={t`Add a webhook provider or IMAP/SMTP mailbox above to ingest and reply to support emails.`}
            />
          ) : (
            <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
              {connections.map((conn) => (
                <div key={conn.id} className="space-y-2 px-4 py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-primary-text" />
                      <span className="text-xs font-semibold text-foreground">{conn.name}</span>
                      <Badge>
                        {conn.webhookProvider ?? conn.provider.replace('email_oauth_', '')}
                      </Badge>
                      <Badge dot pill tone="success">
                        {conn.status}
                      </Badge>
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
                        variant="ghost"
                        size="icon"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(conn.id)}
                        aria-label={t({
                          message: `Delete ${conn.name}`,
                          comment: 'Aria label for button that deletes an email connection'
                        })}
                        className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <p className="type-caption text-muted-foreground">
                    <Trans>
                      From: {conn.fromName} &lt;{conn.fromEmail}&gt; · Reply domain:{' '}
                      <code className="font-mono text-foreground/90">{conn.replyDomain}</code>
                    </Trans>
                  </p>
                  {conn.webhookUrl ? (
                    <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-card px-2.5 py-1.5">
                      <code className="flex-1 truncate font-mono type-micro text-subtle-foreground">
                        {conn.webhookUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyWebhookUrl(conn.id, conn.webhookUrl ?? '')}
                        className="inline-flex cursor-pointer items-center gap-1 type-micro font-medium text-primary-text hover:underline"
                      >
                        {copiedId === conn.id ? (
                          <Check className="h-3 w-3 text-success" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === conn.id ? (
                          <Trans comment="Label shown after copying email webhook URL">
                            Copied
                          </Trans>
                        ) : (
                          <Trans comment="Button that copies email webhook URL">Copy</Trans>
                        )}
                      </button>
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
