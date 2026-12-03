/* biome-ignore-all lint/suspicious/noExplicitAny: Admin panels render newly added dynamic Eden routes before generated route types stabilize. */
/* biome-ignore-all lint/correctness/useExhaustiveDependencies: Panel data reloads intentionally use caller-controlled dependency passthrough. */
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WorkflowBuilder } from '@/components/workflows/workflow-builder'
import {
  createApiKey,
  createIntegration,
  createIssue,
  createLiveCardEndpoint,
  createMacro,
  createWebhook,
  fetchAutomationData,
  fetchDeveloperData,
  fetchIntegrations,
  replayWebhookDelivery
} from '@/lib/api'

interface PanelProps {
  workspaceId: string
}

const inputClass = 'h-8 rounded-md border border-border bg-background px-2 text-xs'
const textareaClass =
  'min-h-28 w-full rounded-md border border-border bg-background p-2 font-mono text-xs'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function useAsyncData<T>(loader: () => Promise<T>, deps: unknown[]) {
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

export function DeveloperPanel({ workspaceId }: PanelProps) {
  const { data, error, loading, reload } = useAsyncData(
    () => fetchDeveloperData(workspaceId),
    [workspaceId]
  )
  const [keyName, setKeyName] = useState('Automation key')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [cardName, setCardName] = useState('Customer context')
  const [cardUrl, setCardUrl] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  async function run(action: () => Promise<unknown>, message: string) {
    try {
      const result = (await action()) as { plaintextKey?: string; signingSecret?: string }
      setNotice([message, result.plaintextKey, result.signingSecret].filter(Boolean).join(' — '))
      await reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4 overflow-y-auto p-6">
      <div>
        <h1 className="text-lg font-semibold">Developer Platform</h1>
        <p className="text-xs text-subtle-foreground">
          Scoped API keys, Standard Webhooks, DLQ replay, and Live Customer Cards. OpenAPI docs are
          available at /docs.
        </p>
      </div>
      {notice ? (
        <div className="rounded border border-border bg-muted p-2 font-mono text-xs">{notice}</div>
      ) : null}
      {error ? (
        <div className="rounded border border-destructive/40 p-2 text-xs text-destructive">
          {error}
        </div>
      ) : null}
      {loading ? <p className="text-xs">Loading developer settings…</p> : null}

      <Section title="Scoped REST API keys">
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(
              () =>
                createApiKey(workspaceId, {
                  name: keyName,
                  scopes: ['conversations:read', 'conversations:write']
                }),
              'API key created'
            )
          }}
        >
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            className="h-8 text-xs"
          />
          <Button size="sm" type="submit">
            Create key
          </Button>
        </form>
        <div className="space-y-1">
          {data?.apiKeys.map((key: any) => (
            <div
              key={key.id}
              className="flex items-center justify-between rounded border border-border px-2 py-1 text-xs"
            >
              <span>
                {key.name} <span className="font-mono text-subtle-foreground">{key.keyPrefix}</span>
              </span>
              <Badge tone={key.revokedAt ? 'destructive' : 'success'}>
                {key.revokedAt ? 'Revoked' : 'Active'}
              </Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Standard Webhooks">
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(
              () =>
                createWebhook(workspaceId, {
                  url: webhookUrl,
                  events: [
                    'conversation.created',
                    'timeline_event.created',
                    'ai.escalated',
                    'sla.warning',
                    'sla.breached',
                    'issue.linked'
                  ]
                }),
              'Webhook created'
            )
          }}
        >
          <Input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://example.com/webhook"
            className="h-8 text-xs"
          />
          <Button size="sm" type="submit">
            Add endpoint
          </Button>
        </form>
        <div className="mb-4 space-y-1">
          {data?.webhooks.map((hook: any) => (
            <div key={hook.id} className="rounded border border-border px-2 py-1 text-xs">
              <span className="font-mono">{hook.url}</span>
              <span className="ml-2 text-subtle-foreground">{hook.events.join(', ')}</span>
            </div>
          ))}
        </div>
        <h3 className="mb-2 text-xs font-semibold">Deliveries / DLQ</h3>
        <div className="space-y-1">
          {data?.deliveries.map((delivery: any) => (
            <div
              key={delivery.id}
              className="flex items-center gap-2 rounded border border-border px-2 py-1 text-xs"
            >
              <Badge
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
              <span className="flex-1 truncate">
                {delivery.eventType} · {delivery.lastError ?? delivery.lastStatusCode ?? 'pending'}
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void run(
                    () => replayWebhookDelivery(workspaceId, delivery.id),
                    'Delivery replayed'
                  )
                }
              >
                Replay
              </Button>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Live Customer Cards">
        <form
          className="mb-3 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void run(
              () => createLiveCardEndpoint(workspaceId, { name: cardName, webhookUrl: cardUrl }),
              'Live card created'
            )
          }}
        >
          <Input
            value={cardName}
            onChange={(e) => setCardName(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            value={cardUrl}
            onChange={(e) => setCardUrl(e.target.value)}
            placeholder="https://example.com/live-card"
            className="h-8 text-xs"
          />
          <Button size="sm" type="submit" className="w-fit">
            Add live card
          </Button>
        </form>
        {data?.liveCards.map((card: any) => (
          <div key={card.id} className="rounded border border-border px-2 py-1 text-xs">
            {card.name} · <span className="font-mono">{card.webhookUrl}</span>
          </div>
        ))}
      </Section>
    </div>
  )
}

export function WorkflowsPanel({ workspaceId }: PanelProps) {
  const { data, error, reload } = useAsyncData(
    () => fetchAutomationData(workspaceId),
    [workspaceId]
  )
  const [macroTitle, setMacroTitle] = useState('Acknowledge customer')
  const [macroBody, setMacroBody] = useState(
    'Thanks for reaching out — we are looking into this now.'
  )

  return (
    <div className="space-y-4 overflow-y-auto p-6">
      <div>
        <h1 className="text-lg font-semibold">Workflows, SLA & Macros</h1>
        <p className="text-xs text-subtle-foreground">
          Declarative YAML workflow automation with deterministic branching and execution history.
        </p>
      </div>
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Workflow builder">
          {/* Visual nodes stay authoritative in memory; YAML remains available for review,
              advanced nested conditions, and exact round-trip editing. */}
          <WorkflowBuilder
            workspaceId={workspaceId}
            workflows={data?.workflows ?? []}
            onSaved={() => void reload()}
          />
        </Section>
        <Section title="Workflows">
          <div className="space-y-1">
            {data?.workflows.map((workflow: any) => (
              <div key={workflow.id} className="rounded border border-border p-2 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium">{workflow.name}</span>
                  <Badge tone={workflow.enabled ? 'success' : 'neutral'}>
                    {workflow.triggerType}
                  </Badge>
                </div>
                <pre className="mt-1 max-h-24 overflow-auto text-[10px] text-subtle-foreground">
                  {workflow.yamlSource}
                </pre>
              </div>
            ))}
          </div>
        </Section>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Execution history">
          {data?.runs.map((run: any) => (
            <div key={run.id} className="mb-1 rounded border border-border p-2 text-xs">
              <Badge
                tone={
                  run.status === 'completed'
                    ? 'success'
                    : run.status === 'skipped'
                      ? 'neutral'
                      : 'destructive'
                }
              >
                {run.status}
              </Badge>{' '}
              {run.triggerType} ·{' '}
              {run.error ?? run.actionResults.map((r: any) => r.actionType).join(', ')}
            </div>
          ))}
        </Section>
        <Section title="Canned macros">
          <form
            className="mb-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void createMacro(workspaceId, {
                title: macroTitle,
                shortcut: null,
                bodyMarkdown: macroBody
              }).then(reload)
            }}
          >
            <Input
              value={macroTitle}
              onChange={(e) => setMacroTitle(e.target.value)}
              className="h-8 text-xs"
            />
            <textarea
              value={macroBody}
              onChange={(e) => setMacroBody(e.target.value)}
              className={textareaClass}
            />
            <Button size="sm" type="submit">
              Create macro
            </Button>
          </form>
          {data?.macros.map((macro: any) => (
            <div key={macro.id} className="mb-1 rounded border border-border p-2 text-xs">
              <b>{macro.title}</b>
              <p className="text-subtle-foreground">{macro.bodyMarkdown}</p>
            </div>
          ))}
        </Section>
      </div>
      <Section title="SLA policies">
        {data?.slaPolicies.length ? (
          data.slaPolicies.map((policy: any) => (
            <div key={policy.id} className="rounded border border-border p-2 text-xs">
              {policy.name} · warning at {Math.round(policy.warningThreshold * 100)}%
            </div>
          ))
        ) : (
          <p className="text-xs text-subtle-foreground">
            No custom SLA policies yet. The automation engine evaluates matching policies with
            business hours when conversations are created.
          </p>
        )}
      </Section>
    </div>
  )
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
    <div className="space-y-4 overflow-y-auto p-6">
      <div>
        <h1 className="text-lg font-semibold">Engineering Integrations</h1>
        <p className="text-xs text-subtle-foreground">
          Slack, Discord, GitHub Issues, and Linear connections with external thread links.
        </p>
      </div>
      {notice ? <div className="rounded bg-muted p-2 text-xs">{notice}</div> : null}
      {error ? <div className="text-xs text-destructive">{error}</div> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Connect provider">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void createIntegration(workspaceId, { provider, name, config: JSON.parse(config) })
                .then(() => {
                  setNotice('Connection created')
                  void reload()
                })
                .catch((err) => setNotice(err instanceof Error ? err.message : String(err)))
            }}
          >
            <select
              value={provider}
              onChange={(e) => {
                // Swapping providers should never leave mismatched secret fields in the form.
                const nextProvider = e.target.value as keyof typeof providerConfigExamples
                setProvider(nextProvider)
                setConfig(providerConfigExamples[nextProvider])
              }}
              className={inputClass}
            >
              <option value="github">GitHub Issues</option>
              <option value="linear">Linear Issues</option>
              <option value="slack">Slack Connect</option>
              <option value="discord">Discord</option>
            </select>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" />
            <p className="text-[11px] text-subtle-foreground">{providerSetupHelp[provider]}</p>
            <textarea
              value={config}
              onChange={(e) => setConfig(e.target.value)}
              className={textareaClass}
            />
            <Button size="sm" type="submit">
              Save connection
            </Button>
          </form>
        </Section>
        <Section title="Connections">
          {data?.connections.map((connection: any) => (
            <div key={connection.id} className="mb-1 rounded border border-border p-2 text-xs">
              <div className="flex justify-between">
                <b>{connection.name}</b>
                <Badge>{connection.provider}</Badge>
              </div>
              <p className="text-subtle-foreground">
                {Object.entries(connection.details)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(' · ')}
              </p>
              <p className="font-mono text-[10px]">{connection.webhookUrl}</p>
            </div>
          ))}
        </Section>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Create linked issue">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              void createIssue(workspaceId, {
                provider: provider === 'linear' ? 'linear' : 'github',
                conversationId,
                title,
                body: 'Created from Subiza conversation'
              })
                .then((result: any) => setNotice(`Linked ${result.link.externalId}`))
                .catch((err) => setNotice(err instanceof Error ? err.message : String(err)))
            }}
          >
            <Input
              value={conversationId}
              onChange={(e) => setConversationId(e.target.value)}
              placeholder="conv_<uuid>"
              className="h-8 font-mono text-xs"
            />
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-8 text-xs"
            />
            <Button size="sm" type="submit">
              Create issue
            </Button>
          </form>
        </Section>
        <Section title="External thread links">
          {data?.links.map((link: any) => (
            <div key={link.id} className="mb-1 rounded border border-border p-2 text-xs">
              <Badge>{link.provider}</Badge>{' '}
              <a className="text-primary-text underline" href={link.externalUrl ?? '#'}>
                {link.externalId}
              </a>
              <span className="ml-2 text-subtle-foreground">{link.status}</span>
            </div>
          ))}
        </Section>
      </div>
    </div>
  )
}

const providerConfigExamples = {
  github: '{"token":"…","owner":"acme","repo":"app"}',
  linear: '{"apiKey":"…","teamId":"…"}',
  slack: '{"botToken":"xoxb-…","signingSecret":"…"}',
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
