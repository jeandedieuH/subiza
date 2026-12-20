/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
/* biome-ignore-all lint/correctness/useExhaustiveDependencies: Panel data reloads intentionally use caller-controlled dependency passthrough. */
import { Trans, useLingui } from '@lingui/react/macro'
import { API_KEY_SCOPE_VALUES, STANDARD_WEBHOOK_EVENT_VALUES } from '@subiza/shared'
import { Check, Code2, Copy, KeyRound, Plus, RefreshCw, Trash2, Webhook, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  createApiKey,
  createLiveCardEndpoint,
  createWebhook,
  deleteWebhook,
  fetchDeveloperData,
  replayWebhookDelivery,
  revokeApiKey,
  updateLiveCardEndpoint,
  updateWebhook
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

interface DeveloperPanelProps {
  workspaceId: string
}

const DEFAULT_API_SCOPES = ['conversations:read', 'conversations:write']
const DEFAULT_WEBHOOK_EVENTS = [
  'conversation.created',
  'timeline_event.created',
  'ai.escalated',
  'sla.warning',
  'sla.breached',
  'issue.linked'
]

function useDeveloperAsyncData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  async function reload() {
    setLoading(true)
    try {
      setData(await loader())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void reload()
  }, deps)
  return { data, error, loading, reload }
}

export function DeveloperPanel({ workspaceId }: DeveloperPanelProps) {
  const { t } = useLingui()
  const { data, error, loading, reload } = useDeveloperAsyncData(
    () => fetchDeveloperData(workspaceId),
    [workspaceId]
  )
  const [keyName, setKeyName] = useState('Automation key')
  const [selectedScopes, setSelectedScopes] = useState<string[]>(DEFAULT_API_SCOPES)
  const [webhookUrl, setWebhookUrl] = useState('')
  const [selectedEvents, setSelectedEvents] = useState<string[]>(DEFAULT_WEBHOOK_EVENTS)
  const [cardName, setCardName] = useState('Customer context')
  const [cardUrl, setCardUrl] = useState('')
  const [secretBanner, setSecretBanner] = useState<{ label: string; secret: string } | null>(null)
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [copiedWorkspaceId, setCopiedWorkspaceId] = useState(false)
  const [revokeKeyTarget, setRevokeKeyTarget] = useState<{ id: string; name: string } | null>(null)
  const [deleteWebhookTarget, setDeleteWebhookTarget] = useState<{
    id: string
    url: string
  } | null>(null)

  useEffect(() => {
    setSecretBanner(null)
    setCopiedSecret(false)
  }, [workspaceId])

  function toggleValue(list: string[], value: string, minLength = 1): string[] {
    if (list.includes(value)) {
      if (list.length <= minLength) return list
      return list.filter((item) => item !== value)
    }
    return [...list, value]
  }

  async function run(action: () => Promise<unknown>, message: string) {
    try {
      const result = (await action()) as { plaintextKey?: string; signingSecret?: string }
      const secret = result.plaintextKey ?? result.signingSecret ?? null
      if (secret) setSecretBanner({ label: message, secret })
      toast.success(message)
      await reload()
    } catch (err) {
      toast.error(t`Action failed`, err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Developer Platform`}
        description={t`Scoped API keys, Standard Webhooks with DLQ replay, and Live Customer Cards. OpenAPI docs available at /docs.`}
        badge={
          <Badge pill>
            <Trans>REST &amp; Webhooks</Trans>
          </Badge>
        }
        actions={
          workspaceId ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                void navigator.clipboard.writeText(workspaceId)
                setCopiedWorkspaceId(true)
                toast.success(t`Workspace ID copied`)
                window.setTimeout(() => setCopiedWorkspaceId(false), 1600)
              }}
            >
              {copiedWorkspaceId ? (
                <Check className="h-3 w-3 text-success" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span className="font-mono">{workspaceId}</span>
            </Button>
          ) : null
        }
      />

      <PageContent maxWidth="lg">
        {secretBanner ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary-subtle/50 px-4 py-3 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-medium text-foreground">
                <Trans>
                  {secretBanner.label} — copy this secret now, it will not be shown again:
                </Trans>
              </p>
              <code className="block truncate font-mono text-foreground">
                {secretBanner.secret}
              </code>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => {
                  void navigator.clipboard.writeText(secretBanner.secret)
                  setCopiedSecret(true)
                  toast.success(t`Secret copied to clipboard`)
                  window.setTimeout(() => setCopiedSecret(false), 1600)
                }}
              >
                {copiedSecret ? (
                  <Check className="h-3 w-3 text-success" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedSecret ? (
                  <Trans comment="Label shown after copying an API key or webhook secret">
                    Copied
                  </Trans>
                ) : (
                  <Trans>Copy secret</Trans>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={t`Dismiss secret banner`}
                onClick={() => setSecretBanner(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
            {error}
          </div>
        ) : null}

        <Tabs defaultValue="keys">
          <TabsList>
            <TabsTrigger value="keys" icon={<KeyRound className="h-3.5 w-3.5" />}>
              <Trans>API Keys</Trans>
            </TabsTrigger>
            <TabsTrigger value="webhooks" icon={<Webhook className="h-3.5 w-3.5" />}>
              <Trans>Webhooks &amp; DLQ</Trans>
            </TabsTrigger>
            <TabsTrigger value="cards" icon={<Code2 className="h-3.5 w-3.5" />}>
              <Trans>Live Customer Cards</Trans>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="keys">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Trans>Scoped REST API Keys</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Issue workspace-scoped bearer tokens for server-to-server integrations and CLI
                    automation.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createApiKey(workspaceId, {
                          name: keyName,
                          scopes: selectedScopes
                        }),
                      t`API key created`
                    )
                  }}
                >
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                      placeholder={t`Key label`}
                      className="min-w-52 flex-1"
                    />
                    <Button size="md" type="submit" disabled={!keyName.trim()}>
                      <Plus className="h-3.5 w-3.5" />
                      <Trans>Create key</Trans>
                    </Button>
                  </div>

                  <div className="space-y-1.5">
                    <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                      <Trans comment="Section label for API key permission scopes">Scopes</Trans>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {API_KEY_SCOPE_VALUES.map((scope) => {
                        const active = selectedScopes.includes(scope)
                        return (
                          <button
                            key={scope}
                            type="button"
                            onClick={() => setSelectedScopes((prev) => toggleValue(prev, scope, 1))}
                            className={cn(
                              'cursor-pointer rounded-md border px-2 py-1 font-mono type-micro transition-colors',
                              active
                                ? 'border-primary/50 bg-primary-subtle/60 text-foreground'
                                : 'border-border/80 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                            )}
                          >
                            {scope === '*'
                              ? t({
                                  message: '* (full access)',
                                  comment: 'API key wildcard scope option'
                                })
                              : scope}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </form>

                {loading ? (
                  <Skeleton className="h-16 w-full rounded-xl" />
                ) : data?.apiKeys.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.apiKeys.map((key: any) => {
                      const createdDate = new Date(key.createdAt).toLocaleDateString()
                      const lastUsedDate = key.lastUsedAt
                        ? new Date(key.lastUsedAt).toLocaleDateString()
                        : null
                      return (
                        <div
                          key={key.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{key.name}</span>
                              <span className="font-mono text-subtle-foreground">
                                {key.keyPrefix}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(key.scopes as string[])?.map((scope: string) => (
                                <Badge key={scope}>{scope}</Badge>
                              ))}
                              <span className="type-micro text-subtle-foreground">
                                <Trans comment="Metadata showing when an API key was created">
                                  Created {createdDate}
                                </Trans>
                                {lastUsedDate
                                  ? ` · ${t({
                                      message: `Last used ${lastUsedDate}`,
                                      comment: 'Metadata showing when an API key was last used'
                                    })}`
                                  : ''}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge dot pill tone={key.revokedAt ? 'destructive' : 'success'}>
                              {key.revokedAt ? (
                                <Trans comment="API key status badge">Revoked</Trans>
                              ) : (
                                <Trans comment="API key status badge">Active</Trans>
                              )}
                            </Badge>
                            {!key.revokedAt ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="text-subtle-foreground hover:text-destructive"
                                onClick={() => setRevokeKeyTarget({ id: key.id, name: key.name })}
                              >
                                <Trans comment="Button that revokes an API key">Revoke</Trans>
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon={<KeyRound className="h-4 w-4" />}
                    title={t`No API keys issued`}
                    description={t`Create a scoped REST API key above to authenticate external requests.`}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="webhooks">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Trans>Standard Webhooks &amp; Deliveries</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Subscribe to conversation, AI escalation, SLA, and issue lifecycle events.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createWebhook(workspaceId, {
                          url: webhookUrl,
                          events: selectedEvents
                        }),
                      t`Webhook created`
                    )
                  }}
                >
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://example.com/webhook"
                      className="min-w-60 flex-1 font-mono"
                    />
                    <Button size="md" type="submit" disabled={!webhookUrl.trim()}>
                      <Plus className="h-3.5 w-3.5" />
                      <Trans>Add endpoint</Trans>
                    </Button>
                  </div>

                  <div className="space-y-1.5">
                    <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                      <Trans>Subscribed Events</Trans>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {STANDARD_WEBHOOK_EVENT_VALUES.map((evt) => {
                        const active = selectedEvents.includes(evt)
                        return (
                          <button
                            key={evt}
                            type="button"
                            onClick={() => setSelectedEvents((prev) => toggleValue(prev, evt, 1))}
                            className={cn(
                              'cursor-pointer rounded-md border px-2 py-1 font-mono type-micro transition-colors',
                              active
                                ? 'border-primary/50 bg-primary-subtle/60 text-foreground'
                                : 'border-border/80 bg-background/60 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                            )}
                          >
                            {evt}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </form>

                {data?.webhooks.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.webhooks.map((hook: any) => (
                      <div
                        key={hook.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="truncate font-mono text-foreground">{hook.url}</p>
                          <p className="type-caption text-subtle-foreground">
                            {hook.events.join(' · ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={Boolean(hook.enabled)}
                            aria-label={t({
                              message: `Toggle webhook ${hook.url}`,
                              comment:
                                'Aria label for switch enabling or pausing a webhook endpoint'
                            })}
                            onCheckedChange={(checked) =>
                              void run(
                                () =>
                                  updateWebhook(workspaceId, hook.id, {
                                    url: hook.url,
                                    events: hook.events,
                                    enabled: checked
                                  }),
                                checked ? t`Webhook enabled` : t`Webhook paused`
                              )
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                            aria-label={t({
                              message: `Delete webhook ${hook.url}`,
                              comment: 'Aria label for button that deletes a webhook endpoint'
                            })}
                            onClick={() => setDeleteWebhookTarget({ id: hook.id, url: hook.url })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="space-y-2 border-t border-border/70 pt-4">
                  <p className="text-xs font-semibold text-foreground">
                    <Trans>Deliveries / DLQ</Trans>
                  </p>
                  {data?.deliveries.length ? (
                    <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                      {data.deliveries.map((delivery: any) => (
                        <div
                          key={delivery.id}
                          className="flex items-center gap-3 px-4 py-2.5 text-xs"
                        >
                          <Badge
                            pill
                            tone={
                              delivery.status === 'delivered'
                                ? 'success'
                                : delivery.status === 'dlq'
                                  ? 'destructive'
                                  : 'warning'
                            }
                          >
                            {delivery.status}
                          </Badge>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {delivery.eventType}
                            </span>{' '}
                            ·{' '}
                            {delivery.lastError ??
                              delivery.lastStatusCode ??
                              t({
                                message: 'pending',
                                comment:
                                  'Fallback webhook delivery status when no response code exists yet'
                              })}
                          </span>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() =>
                              void run(
                                () => replayWebhookDelivery(workspaceId, delivery.id),
                                t`Delivery replayed`
                              )
                            }
                          >
                            <RefreshCw className="h-3 w-3" />
                            <Trans comment="Button that replays a failed webhook delivery">
                              Replay
                            </Trans>
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-subtle-foreground">
                      <Trans>No webhook deliveries yet.</Trans>
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cards">
            <Card>
              <CardHeader>
                <CardTitle>
                  <Trans>Live Customer Cards</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Render real-time billing, subscription, or order data inside the Inbox Contact
                    Inspector.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-3 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void run(
                      () =>
                        createLiveCardEndpoint(workspaceId, {
                          name: cardName,
                          webhookUrl: cardUrl
                        }),
                      t`Live card created`
                    )
                  }}
                >
                  <div>
                    <Label>
                      <Trans>Card Name</Trans>
                    </Label>
                    <Input value={cardName} onChange={(e) => setCardName(e.target.value)} />
                  </div>
                  <div>
                    <Label>
                      <Trans>Endpoint URL</Trans>
                    </Label>
                    <Input
                      value={cardUrl}
                      onChange={(e) => setCardUrl(e.target.value)}
                      placeholder="https://example.com/live-card"
                      className="font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button size="md" type="submit" disabled={!cardName.trim() || !cardUrl.trim()}>
                      <Plus className="h-3.5 w-3.5" />
                      <Trans>Add live card</Trans>
                    </Button>
                  </div>
                </form>

                {data?.liveCards.length ? (
                  <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-background/60">
                    {data.liveCards.map((card: any) => (
                      <div
                        key={card.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1 truncate">
                          <span className="font-medium text-foreground">{card.name}</span> ·{' '}
                          <span className="font-mono text-subtle-foreground">
                            {card.webhookUrl}
                          </span>
                        </div>
                        <Switch
                          checked={Boolean(card.enabled)}
                          aria-label={t({
                            message: `Toggle live card ${card.name}`,
                            comment:
                              'Aria label for switch enabling or pausing a live customer card'
                          })}
                          onCheckedChange={(checked) =>
                            void run(
                              () =>
                                updateLiveCardEndpoint(workspaceId, card.id, {
                                  name: card.name,
                                  webhookUrl: card.webhookUrl,
                                  cacheTtlSeconds: card.cacheTtlSeconds ?? 60,
                                  timeoutMs: card.timeoutMs ?? 3000,
                                  enabled: checked
                                }),
                              checked ? t`Live card enabled` : t`Live card paused`
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Code2 className="h-4 w-4" />}
                    title={t`No live card endpoints`}
                    description={t`Register an HTTPS endpoint above to surface live account cards in the inspector.`}
                  />
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <ConfirmDialog
          open={Boolean(revokeKeyTarget)}
          onClose={() => setRevokeKeyTarget(null)}
          onConfirm={() => {
            if (!revokeKeyTarget) return
            void run(() => revokeApiKey(workspaceId, revokeKeyTarget.id), t`API key revoked`)
          }}
          title={t({
            message: `Revoke API key "${revokeKeyTarget?.name ?? ''}"?`,
            comment: 'Confirmation dialog title for revoking an API key'
          })}
          description={t`Any script, CLI job, or integration using this token will immediately lose access.`}
          confirmLabel={t`Revoke key`}
          tone="destructive"
        />

        <ConfirmDialog
          open={Boolean(deleteWebhookTarget)}
          onClose={() => setDeleteWebhookTarget(null)}
          onConfirm={() => {
            if (!deleteWebhookTarget) return
            void run(
              () => deleteWebhook(workspaceId, deleteWebhookTarget.id),
              t`Webhook endpoint deleted`
            )
          }}
          title={t`Delete webhook endpoint?`}
          description={(() => {
            const targetUrl = deleteWebhookTarget?.url ?? t`this endpoint`
            return t`Remove ${targetUrl} and stop all future event deliveries.`
          })()}
          confirmLabel={t`Delete webhook`}
          tone="destructive"
        />
      </PageContent>
    </PageShell>
  )
}
