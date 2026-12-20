/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { safeHref } from '@subiza/shared'
import { GitBranch, Link2, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Textarea } from '@/components/ui/textarea'
import { useAsyncData } from '@/hooks/use-async-data'
import {
  buildApiUrl,
  createIntegration,
  createIssue,
  fetchIntegrations,
  integrationOAuthStartUrl
} from '@/lib/api'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { EngineeringConnectionControls } from './engineering-connection-controls'
import { SlackConnectionControls } from './slack-connection-controls'

interface PanelProps {
  workspaceId: string
}

export function IntegrationsPanel({ workspaceId }: PanelProps) {
  const { t } = useLingui()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canIntegrations = hasFeature('integrations')
  const { data, error, reload } = useAsyncData(
    () => (canIntegrations ? fetchIntegrations(workspaceId) : Promise.resolve(null)),
    [workspaceId, canIntegrations]
  )
  const [provider, setProvider] = useState<keyof typeof providerConfigExamples>('github')
  const [issueProvider, setIssueProvider] = useState<'github' | 'linear'>('github')
  const [name, setName] = useState('Engineering')
  const [config, setConfig] = useState('{"token":"…","owner":"acme","repo":"app"}')
  const [conversationId, setConversationId] = useState('')
  const [title, setTitle] = useState('Customer-reported issue')
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const oauth = params.get('oauth')
    if (oauth === 'connected') {
      const msgText = t`Integration connected via OAuth`
      setNotice(msgText)
      toast.success(msgText)
      void reload()
    } else if (oauth === 'error') {
      const reason = params.get('reason') ?? t`OAuth authorization failed`
      setNotice(reason)
      toast.error(t`OAuth failed`, reason)
    }
  }, [reload, t])

  if (entitlements && isCloud && !canIntegrations) {
    return (
      <PageShell>
        <PageHeader
          title={t`Engineering Integrations`}
          description={t`Upgrade to Growth or higher to connect GitHub, Linear, Slack, and Discord.`}
        />
        <PageContent maxWidth="xl">
          <PlanGateCard
            title={t`Integrations require Growth or higher`}
            description={t`Sync customer conversations with GitHub Issues, Linear, Slack Connect, and Discord on Growth, Scale, or Enterprise.`}
            requiredPlan={t`Growth+`}
          />
        </PageContent>
      </PageShell>
    )
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Engineering Integrations`}
        description={t`Connect GitHub Issues, Linear, Slack Connect, and Discord with two-way thread sync.`}
        badge={
          <Badge pill>
            <Trans>2-Way Sync</Trans>
          </Badge>
        }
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
              <CardTitle>
                <Trans>Connect Provider</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Choose an engineering or chat integration target.</Trans>
              </CardDescription>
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
                    <Trans>Recommended secure setup</Trans>
                  </p>
                  <p className="mb-3 text-[11px] text-muted-foreground">
                    <Trans>
                      OAuth stores encrypted tokens on the server and avoids copying bot tokens
                      manually.
                    </Trans>
                  </p>
                  <Button
                    size="md"
                    type="button"
                    onClick={() => {
                      window.location.href = integrationOAuthStartUrl(workspaceId, provider)
                    }}
                  >
                    {provider === 'github' ? (
                      <Trans>Connect GitHub with OAuth</Trans>
                    ) : provider === 'linear' ? (
                      <Trans>Connect Linear with OAuth</Trans>
                    ) : (
                      <Trans>Connect Slack with OAuth</Trans>
                    )}
                  </Button>
                </div>
              )}

              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  let parsedConfig: unknown
                  try {
                    parsedConfig = JSON.parse(config)
                  } catch {
                    const message = t`Configuration must be valid JSON`
                    setNotice(message)
                    toast.error(t`Invalid JSON`, message)
                    return
                  }
                  void createIntegration(workspaceId, {
                    provider,
                    name,
                    config: parsedConfig as Record<string, string>
                  })
                    .then(() => {
                      setNotice(t`Connection created`)
                      toast.success(t`Integration connected`, name)
                      void reload()
                    })
                    .catch((err) => {
                      const message = err instanceof Error ? err.message : String(err)
                      setNotice(message)
                      toast.error(t`Connection failed`, message)
                    })
                }}
              >
                <div>
                  <Label>
                    <Trans>Connection Name</Trans>
                  </Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <p className="type-caption text-muted-foreground">
                  {t(providerSetupHelp[provider])}
                </p>
                <div>
                  <Label>
                    <Trans>Configuration JSON</Trans>
                  </Label>
                  <Textarea
                    mono
                    value={config}
                    onChange={(e) => setConfig(e.target.value)}
                    className="min-h-24"
                  />
                </div>
                <Button size="md" type="submit">
                  <Plus className="h-3.5 w-3.5" />
                  <Trans>Save connection</Trans>
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <Trans>Active Connections</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Configured external engineering and chat bridges.</Trans>
              </CardDescription>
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
                        <div className="flex items-center gap-1.5">
                          <Badge pill tone="accent">
                            {connection.provider}
                          </Badge>
                          <button
                            type="button"
                            aria-label={t`Delete ${connection.name}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-subtle-foreground hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => {
                              void fetch(
                                buildApiUrl(
                                  `/api/v1/workspaces/${workspaceId}/integrations/${connection.id}`
                                ),
                                { method: 'DELETE', credentials: 'include' }
                              ).then((res) => {
                                if (res.ok) {
                                  toast.info(t`Integration removed`)
                                  void reload()
                                } else {
                                  toast.error(t`Failed to remove integration`)
                                }
                              })
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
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
                  title={t`No connections configured`}
                  description={t`Connect GitHub, Linear, Slack, or Discord on the left.`}
                />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>
                <Trans>Create Linked Issue</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Escalate a customer conversation directly into GitHub or Linear.</Trans>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault()
                  void createIssue(workspaceId, {
                    provider: issueProvider,
                    conversationId,
                    title,
                    body: 'Created from Subiza conversation'
                  })
                    .then((result: any) => {
                      setNotice(
                        t({
                          message: `Linked ${result.link.externalId}`,
                          comment: 'Status notice after linking an external GitHub or Linear issue'
                        })
                      )
                      toast.success(t`Issue linked`, result.link.externalId)
                    })
                    .catch((err) => {
                      const message = err instanceof Error ? err.message : String(err)
                      setNotice(message)
                      toast.error(t`Failed to link issue`, message)
                    })
                }}
              >
                <div className="flex gap-2">
                  {(['github', 'linear'] as const).map((p) => (
                    <Button
                      key={p}
                      type="button"
                      size="xs"
                      variant={issueProvider === p ? 'primary' : 'outline'}
                      onClick={() => setIssueProvider(p)}
                    >
                      {p === 'github' ? 'GitHub' : 'Linear'}
                    </Button>
                  ))}
                </div>
                <div>
                  <Label>
                    <Trans>Conversation ID</Trans>
                  </Label>
                  <Input
                    value={conversationId}
                    onChange={(e) => setConversationId(e.target.value)}
                    placeholder="conv_<uuid>"
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label>
                    <Trans>Issue Title</Trans>
                  </Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <Button size="md" type="submit">
                  <Link2 className="h-3.5 w-3.5" />
                  <Trans>Create issue</Trans>
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <Trans>External Thread Links</Trans>
              </CardTitle>
              <CardDescription>
                <Trans>Issues and engineering threads bound to inbox tickets.</Trans>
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
                  title={t`No external links yet`}
                  description={t`Linked GitHub issues and Linear tickets will appear here.`}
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

const providerSetupHelp: Record<keyof typeof providerConfigExamples, MessageDescriptor> = {
  github: msg({
    message: 'GitHub creates customer-linked issues in the configured repository.'
  }),
  linear: msg({
    message: 'Linear creates customer-linked issues in the configured team.'
  }),
  slack: msg({
    message:
      'Add the displayed webhook URL as a Slack Events API request URL and subscribe to message events. Agent replies are posted back into the source thread.'
  }),
  discord: msg({
    message:
      'Discord interactions are signature-verified; normal channel messages are ingested by the secure bot poller across channelIds (or defaultChannelId). Agent replies are posted back to the channel.'
  })
}
