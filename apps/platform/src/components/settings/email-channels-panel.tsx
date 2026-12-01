import { EMAIL_WEBHOOK_PROVIDER_VALUES, type EmailWebhookProvider } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Mail, Plus, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createEmailConnection, deleteEmailConnection, fetchEmailConnections } from '@/lib/api'

export function EmailChannelsPanel({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'email_webhook' | 'email_imap_smtp'>('email_webhook')
  const [name, setName] = useState('')
  const [fromName, setFromName] = useState('Support Team')
  const [fromEmail, setFromEmail] = useState('')
  const [replyDomain, setReplyDomain] = useState('')
  const [webhookProvider, setWebhookProvider] = useState<EmailWebhookProvider>('resend')
  const [apiKey, setApiKey] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')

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

  const createMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('Workspace not selected')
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
              webhookSecret: webhookSecret.trim()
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
      setName('')
      setApiKey('')
      setWebhookSecret('')
      setSmtpPass('')
      setImapPass('')
      await queryClient.invalidateQueries({ queryKey: ['email-connections', workspaceId] })
    }
  })

  const deleteMutation = useMutation({
    mutationFn: (connectionId: string) =>
      deleteEmailConnection({ workspaceId: workspaceId ?? '', connectionId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['email-connections', workspaceId] })
    }
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    createMutation.mutate()
  }

  function copyWebhookUrl(id: string, url: string) {
    void navigator.clipboard.writeText(url)
    setCopiedId(id)
    window.setTimeout(() => setCopiedId(null), 1500)
  }

  const connections = connectionsQuery.data?.connections ?? []

  return (
    <main className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Email Channels</h2>
            <p className="text-xs text-muted-foreground">
              Connect Resend, Postmark, Mailgun, SES, Emailit webhooks, or self-hosted IMAP/SMTP.
            </p>
          </div>
          <Badge tone="accent">AES-256-GCM Encrypted</Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Add Email Connection</CardTitle>
            <CardDescription>
              Credentials are encrypted per-workspace with AAD binding before storage.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex gap-1 rounded-md border border-border bg-background p-1">
              <button
                type="button"
                onClick={() => setMode('email_webhook')}
                className={`flex-1 rounded py-1.5 text-xs font-medium ${
                  mode === 'email_webhook'
                    ? 'bg-accent text-accent-foreground'
                    : 'text-subtle-foreground hover:text-foreground'
                }`}
              >
                Webhook & API Provider
              </button>
              <button
                type="button"
                onClick={() => setMode('email_imap_smtp')}
                className={`flex-1 rounded py-1.5 text-xs font-medium ${
                  mode === 'email_imap_smtp'
                    ? 'bg-accent text-accent-foreground'
                    : 'text-subtle-foreground hover:text-foreground'
                }`}
              >
                Self-Hosted IMAP / SMTP
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="conn-name">Connection Name</Label>
                  <Input
                    id="conn-name"
                    required
                    placeholder="Primary Support Email"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="conn-from-name">Sender Display Name</Label>
                  <Input
                    id="conn-from-name"
                    required
                    value={fromName}
                    onChange={(e) => setFromName(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="conn-from-email">From Email</Label>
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
                  <Label htmlFor="conn-reply-domain">Reply Subaddress Domain</Label>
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
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="conn-provider">Provider</Label>
                    <select
                      id="conn-provider"
                      value={webhookProvider}
                      onChange={(e) => setWebhookProvider(e.target.value as EmailWebhookProvider)}
                      className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none"
                    >
                      {EMAIL_WEBHOOK_PROVIDER_VALUES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="conn-api-key">API Key</Label>
                    <Input
                      id="conn-api-key"
                      type="password"
                      required
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="conn-webhook-secret">Webhook Signing Secret</Label>
                    <Input
                      id="conn-webhook-secret"
                      type="password"
                      required
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <Label htmlFor="smtp-host">SMTP Host</Label>
                    <Input
                      id="smtp-host"
                      required
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="smtp-port">SMTP Port</Label>
                    <Input
                      id="smtp-port"
                      type="number"
                      required
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="smtp-user">SMTP User</Label>
                    <Input
                      id="smtp-user"
                      required
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="smtp-pass">SMTP Password</Label>
                    <Input
                      id="smtp-pass"
                      type="password"
                      required
                      value={smtpPass}
                      onChange={(e) => setSmtpPass(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="imap-host">IMAP Host</Label>
                    <Input
                      id="imap-host"
                      required
                      value={imapHost}
                      onChange={(e) => setImapHost(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="imap-port">IMAP Port</Label>
                    <Input
                      id="imap-port"
                      type="number"
                      required
                      value={imapPort}
                      onChange={(e) => setImapPort(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="imap-user">IMAP User</Label>
                    <Input
                      id="imap-user"
                      required
                      value={imapUser}
                      onChange={(e) => setImapUser(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="imap-pass">IMAP Password</Label>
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
                {createMutation.isPending ? 'Saving...' : 'Save Email Connection'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Configured Email Connections</CardTitle>
            <CardDescription>
              Active inbound & outbound email channels for this workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {connections.length === 0 ? (
              <p className="py-4 text-center text-xs text-subtle-foreground">
                No email connections configured yet.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {connections.map((conn) => (
                  <div key={conn.id} className="space-y-1.5 px-3 py-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Mail className="h-3.5 w-3.5 text-primary-text" />
                        <span className="text-xs font-semibold">{conn.name}</span>
                        <Badge>{conn.webhookProvider ?? conn.provider}</Badge>
                        <Badge tone="success">{conn.status}</Badge>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(conn.id)}
                        aria-label={`Delete ${conn.name}`}
                        className="h-7 w-7 p-0 text-subtle-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <p className="type-caption text-muted-foreground">
                      From: {conn.fromName} &lt;{conn.fromEmail}&gt; · Reply domain:{' '}
                      <code className="font-mono">{conn.replyDomain}</code>
                    </p>
                    {conn.webhookUrl ? (
                      <div className="flex items-center gap-2 rounded bg-background px-2 py-1">
                        <code className="flex-1 truncate font-mono type-micro text-subtle-foreground">
                          {conn.webhookUrl}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyWebhookUrl(conn.id, conn.webhookUrl ?? '')}
                          className="inline-flex items-center gap-1 type-micro font-medium text-primary-text"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedId === conn.id ? 'Copied' : 'Copy'}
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
    </main>
  )
}
