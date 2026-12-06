/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
import { safeHref } from '@subiza/shared'
import { GitBranch, Link2, Plus } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Textarea } from '@/components/ui/textarea'
import { useAsyncData } from '@/hooks/use-async-data'
import {
  createIntegration,
  createIssue,
  fetchIntegrations,
  integrationOAuthStartUrl
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { EngineeringConnectionControls } from './engineering-connection-controls'
import { SlackConnectionControls } from './slack-connection-controls'

interface PanelProps {
  workspaceId: string
}

export function IntegrationsPanel({ workspaceId }: PanelProps) {
  const { data, error, reload } = useAsyncData(() => fetchIntegrations(workspaceId), [workspaceId])
  const [provider, setProvider] = useState<keyof typeof providerConfigExamples>('github')
  const [name, setName] = useState('Engineering')
  const [config, setConfig] = useState('{"token":"…","owner":"acme","repo":"app"}')
  const [conversationId, setConversationId] = useState('')
  const [title, setTitle] = useState('Customer-reported issue')
  const [notice, setNotice] = useState<string | null>(null)

  return (
    <PageShell>
      <PageHeader
        title="Engineering Integrations"
        description="Connect GitHub Issues, Linear, Slack Connect, and Discord with two-way thread sync."
        badge={<Badge pill>2-Way Sync</Badge>}
      />

      <PageContent maxWidth="xl">
        {notice ? (
          <div className="rounded-xl border border-primary/40 bg-primary-subtle/40 px-4 py-2.5 text-xs text-foreground">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 px-4 py-2.5 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Connect Provider</CardTitle>
              <CardDescription>Choose an engineering or chat integration target.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    ['github', 'GitHub'],
                    ['linear', 'Linear'],
                    ['slack', 'Slack'],
                    ['discord', 'Discord']
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      // Swapping providers should never leave mismatched secret fields in the form.
                      setProvider(key)
                      setConfig(providerConfigExamples[key])
                    }}
                    className={cn(
                      'cursor-pointer rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                      provider === key
                        ? 'border-primary/50 bg-primary-subtle/50 text-foreground'
                        : 'border-border/80 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {provider === 'discord' ? null : (
                <div className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <p className="mb-2 text-xs font-medium text-foreground">
                    Recommended secure setup
                  </p>
                  <p className="mb-3 text-[11px] text-muted-foreground">
                    OAuth stores encrypted tokens on the server and avoids copying bot tokens
                    manually.
                  </p>
                  <Button
                    size="md"
                    type="button"
                    onClick={() => {
                      window.location.href = integrationOAuthStartUrl(workspaceId, provider)
                    }}
                  >
                    Connect{' '}
                    {provider === 'github' ? 'GitHub' : provider === 'linear' ? 'Linear' : 'Slack'}{' '}
                    with OAuth
                  </Button>
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void createIntegration(workspaceId, {
                    provider,
                    name,
                    config: JSON.parse(config)
                  })
                    .then(() => {
                      setNotice('Connection created')
                      toast.success('Integration connected', name)
                      void reload()
                    })
                    .catch((err) => {
                      const msg = err instanceof Error ? err.message : String(err)
                      setNotice(msg)
                      toast.error('Connection failed', msg)
                    })
                }}
              >
                <div>
                  <Label>Connection Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <p className="type-caption text-muted-foreground">{providerSetupHelp[provider]}</p>
                <div>
                  <Label>Configuration JSON</Label>
                  <Textarea
                    mono
                    value={config}
                    onChange={(e) => setConfig(e.target.value)}
                    className="min-h-24"
                  />
                </div>
                <Button size="md" type="submit">
                  <Plus className="h-3.5 w-3.5" />
                  Save connection
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Active Connections</CardTitle>
              <CardDescription>Configured external engineering and chat bridges.</CardDescription>
            </CardHeader>
            <CardContent>
              {data?.connections.length ? (
                <div className="space-y-2.5">
                  {data.connections.map((connection: any) => (
                    <div
                      key={connection.id}
                      className="space-y-1.5 rounded-xl border border-border/80 bg-background/60 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{connection.name}</span>
                        <Badge pill tone="accent">
                          {connection.provider}
                        </Badge>
                      </div>
                      <p className="type-caption text-muted-foreground">
                        {Object.entries(connection.details)
                          .map(([k, v]) => `${k}=${formatConnectionDetail(v)}`)
                          .join(' · ')}
                      </p>
                      <p className="truncate font-mono type-micro text-subtle-foreground">
                        {connection.webhookUrl}
                      </p>
                      {connection.provider === 'slack' ? (
                        <SlackConnectionControls
                          workspaceId={workspaceId}
                          connection={connection}
                          onSaved={() => void reload()}
                        />
                      ) : null}
                      {connection.provider === 'github' || connection.provider === 'linear' ? (
                        <EngineeringConnectionControls
                          workspaceId={workspaceId}
                          connection={connection}
                          onSaved={() => void reload()}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<GitBranch className="h-4 w-4" />}
                  title="No connections configured"
                  description="Connect GitHub, Linear, Slack, or Discord on the left."
                />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Create Linked Issue</CardTitle>
              <CardDescription>
                Escalate a customer conversation directly into GitHub or Linear.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void createIssue(workspaceId, {
                    provider: provider === 'linear' ? 'linear' : 'github',
                    conversationId,
                    title,
                    body: 'Created from Subiza conversation'
                  })
                    .then((result: any) => {
                      setNotice(`Linked ${result.link.externalId}`)
                      toast.success('Issue linked', result.link.externalId)
                    })
                    .catch((err) => {
                      const msg = err instanceof Error ? err.message : String(err)
                      setNotice(msg)
                      toast.error('Failed to link issue', msg)
                    })
                }}
              >
                <div>
                  <Label>Conversation ID</Label>
                  <Input
                    value={conversationId}
                    onChange={(e) => setConversationId(e.target.value)}
                    placeholder="conv_<uuid>"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>Issue Title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <Button size="md" type="submit">
                  <Link2 className="h-3.5 w-3.5" />
                  Create issue
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>External Thread Links</CardTitle>
              <CardDescription>
                Issues and engineering threads bound to inbox tickets.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data?.links.length ? (
                <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                  {data.links.map((link: any) => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <Badge pill>{link.provider}</Badge>
                        <a
                          className="font-mono text-primary-text hover:underline"
                          href={safeHref(link.externalUrl) ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {link.externalId}
                        </a>
                      </div>
                      <Badge pill tone="neutral">
                        {link.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<Link2 className="h-4 w-4" />}
                  title="No external links yet"
                  description="Linked GitHub issues and Linear tickets will appear here."
                />
              )}
            </CardContent>
          </Card>
        </div>
      </PageContent>
    </PageShell>
  )
}

function formatConnectionDetail(value: unknown) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value) ?? ''
}

const providerConfigExamples = {
  github: '{"token":"…","owner":"acme","repo":"app"}',
  linear: '{"apiKey":"…","teamId":"…"}',
  slack: '{"botToken":"xoxb-…","signingSecret":"…","alertsOnly":false}',
  discord: '{"botToken":"…","publicKey":"…","defaultChannelId":"…","channelIds":["…"]}'
} as const

const providerSetupHelp: Record<keyof typeof providerConfigExamples, string> = {
  github: 'GitHub creates customer-linked issues in the configured repository.',
  linear: 'Linear creates customer-linked issues in the configured team.',
  slack:
    'Add the displayed webhook URL as a Slack Events API request URL and subscribe to message events. Agent replies are posted back into the source thread.',
  discord:
    'Discord interactions are signature-verified; normal channel messages are ingested by the secure bot poller across channelIds (or defaultChannelId). Agent replies are posted back to the channel.'
}
