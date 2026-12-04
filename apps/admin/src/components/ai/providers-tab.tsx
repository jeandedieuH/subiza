import type { AiProvider, PlatformAiProviderDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Cpu, KeyRound, RefreshCw, Save, Wallet, Zap } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  fetchAdminProviders,
  fetchGatewayCredits,
  saveAdminProvider,
  syncGatewayModels,
  testAdminProvider
} from '@/lib/admin-api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'

interface ProviderFormDraft {
  enabled: boolean
  apiKey: string
  baseUrl: string
  teamIdOrSlug: string
}

export function ProvidersTab() {
  const queryClient = useQueryClient()
  const [drafts, setDrafts] = useState<Record<string, ProviderFormDraft>>({})
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; error: string | null }>
  >({})

  const providersQuery = useQuery({
    queryKey: ['admin-providers'],
    queryFn: fetchAdminProviders
  })

  const creditsQuery = useQuery({
    queryKey: ['admin-gateway-credits'],
    queryFn: fetchGatewayCredits
  })

  useEffect(() => {
    const rows = providersQuery.data?.providers
    if (!rows) return
    setDrafts((prev) => {
      const next: Record<string, ProviderFormDraft> = {}
      for (const row of rows) {
        next[row.provider] = {
          enabled: row.enabled,
          apiKey: prev[row.provider]?.apiKey ?? '',
          baseUrl: row.baseUrl ?? '',
          teamIdOrSlug: row.teamIdOrSlug ?? ''
        }
      }
      return next
    })
  }, [providersQuery.data])

  const saveMutation = useMutation({
    mutationFn: ({ provider, draft }: { provider: AiProvider; draft: ProviderFormDraft }) =>
      saveAdminProvider({
        provider,
        data: {
          enabled: draft.enabled,
          ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
          baseUrl: draft.baseUrl.trim() || null,
          teamIdOrSlug: draft.teamIdOrSlug.trim() || null
        }
      }),
    onSuccess: async (_res, vars) => {
      toast.success(`${vars.provider} credentials updated`)
      setDrafts((prev) => ({
        ...prev,
        [vars.provider]: { ...vars.draft, apiKey: '' }
      }))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-providers'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-gateway-credits'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] })
      ])
    },
    onError: (err) => toast.error('Failed to save provider', err.message)
  })

  const testMutation = useMutation({
    mutationFn: (provider: AiProvider) => testAdminProvider(provider),
    onSuccess: async (res, provider) => {
      setTestResults((prev) => ({ ...prev, [provider]: res }))
      if (res.ok) {
        toast.success(`${provider} healthy`, `Ping completed in ${res.latencyMs}ms`)
      } else {
        toast.error(`${provider} check failed`, res.error ?? 'Unknown error')
      }
      await queryClient.invalidateQueries({ queryKey: ['admin-providers'] })
    },
    onError: (err) => toast.error('Connection test failed', err.message)
  })

  const syncMutation = useMutation({
    mutationFn: syncGatewayModels,
    onSuccess: async (res) => {
      toast.success('Gateway models synced', `${res.created} added, ${res.updated} updated`)
      await queryClient.invalidateQueries({ queryKey: ['admin-models'] })
    },
    onError: (err) => toast.error('Sync failed', err.message)
  })

  function updateDraft(provider: string, patch: Partial<ProviderFormDraft>) {
    setDrafts((prev) => {
      const current = prev[provider] ?? {
        enabled: false,
        apiKey: '',
        baseUrl: '',
        teamIdOrSlug: ''
      }
      return { ...prev, [provider]: { ...current, ...patch } }
    })
  }

  function handleSave(event: FormEvent, row: PlatformAiProviderDto) {
    event.preventDefault()
    const draft = drafts[row.provider] ?? {
      enabled: row.enabled,
      apiKey: '',
      baseUrl: row.baseUrl ?? '',
      teamIdOrSlug: row.teamIdOrSlug ?? ''
    }
    saveMutation.mutate({ provider: row.provider, draft })
  }

  const rows = providersQuery.data?.providers ?? []
  const gatewayRow = rows.find((r) => r.provider === 'gateway')
  const fallbackRows = rows.filter((r) => r.provider !== 'gateway')

  return (
    <div className="space-y-5">
      {gatewayRow ? (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-primary-text" />
                  <CardTitle>Vercel AI Gateway (Primary Cloud Engine)</CardTitle>
                  {gatewayRow.configured || gatewayRow.envFallbackConfigured ? (
                    <Badge dot pill tone="success">
                      {gatewayRow.configured ? 'DB Key Active' : 'Env Key Active'}
                    </Badge>
                  ) : (
                    <Badge pill tone="warning">
                      Not Configured
                    </Badge>
                  )}
                </div>
                <CardDescription className="mt-1">
                  Single unified endpoint routing across OpenAI, Anthropic, Google Gemini, and more.
                  Credentials are encrypted with AES-256-GCM.
                </CardDescription>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => testMutation.mutate('gateway')}
                  disabled={testMutation.isPending}
                >
                  <Zap className="h-3.5 w-3.5" />
                  Test Ping
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => syncMutation.mutate()}
                  disabled={syncMutation.isPending}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {syncMutation.isPending ? 'Syncing...' : 'Sync Gateway Catalog'}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {creditsQuery.data?.configured ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <p className="flex items-center gap-1.5 type-micro uppercase tracking-wider text-subtle-foreground">
                    <Wallet className="h-3 w-3 text-primary-text" /> Gateway Balance
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold text-foreground">
                    {creditsQuery.data.balance ? `$${creditsQuery.data.balance}` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                    Total Consumed
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold text-foreground">
                    {creditsQuery.data.totalUsed ? `$${creditsQuery.data.totalUsed}` : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-background/60 p-3">
                  <p className="type-micro uppercase tracking-wider text-subtle-foreground">
                    Health Status
                  </p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <CheckCircle2
                      className={cn(
                        'h-3.5 w-3.5',
                        gatewayRow.healthStatus === 'healthy'
                          ? 'text-success'
                          : gatewayRow.healthStatus === 'error'
                            ? 'text-destructive'
                            : 'text-subtle-foreground'
                      )}
                    />
                    <span className="capitalize">{gatewayRow.healthStatus}</span>
                    {testResults.gateway ? (
                      <span className="font-mono text-muted-foreground">
                        ({testResults.gateway.latencyMs}ms)
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>
            ) : null}

            <form onSubmit={(e) => handleSave(e, gatewayRow)} className="space-y-3">
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <Label htmlFor="gw-key">Gateway API Key</Label>
                  <Input
                    id="gw-key"
                    type="password"
                    value={drafts.gateway?.apiKey ?? ''}
                    onChange={(e) => updateDraft('gateway', { apiKey: e.target.value })}
                    placeholder={
                      gatewayRow.configured
                        ? 'Saved — enter new key to rotate'
                        : 'vck_... or AI_GATEWAY_API_KEY'
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="gw-url">Gateway Base URL</Label>
                  <Input
                    id="gw-url"
                    value={drafts.gateway?.baseUrl ?? ''}
                    onChange={(e) => updateDraft('gateway', { baseUrl: e.target.value })}
                    placeholder="https://ai-gateway.vercel.sh/v4/ai"
                  />
                </div>
                <div>
                  <Label htmlFor="gw-team">Vercel Team ID / Slug (optional)</Label>
                  <Input
                    id="gw-team"
                    value={drafts.gateway?.teamIdOrSlug ?? ''}
                    onChange={(e) => updateDraft('gateway', { teamIdOrSlug: e.target.value })}
                    placeholder="team_..."
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={drafts.gateway?.enabled ?? gatewayRow.enabled}
                    onCheckedChange={(checked) => updateDraft('gateway', { enabled: checked })}
                    aria-label="Enable Vercel AI Gateway"
                  />
                  <span>Enable Vercel AI Gateway for Cloud workspaces</span>
                </div>
                <Button type="submit" size="sm" disabled={saveMutation.isPending}>
                  <Save className="h-3.5 w-3.5" />
                  Save Gateway Config
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Direct Fallback Providers (Optional)</CardTitle>
          <CardDescription>
            Configure direct vendor keys if you want fallback routes outside Vercel AI Gateway
            (e.g., <span className="font-mono">openai:gpt-4.1-mini</span> or{' '}
            <span className="font-mono">anthropic:claude-sonnet-4.5</span>).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2">
            {fallbackRows.map((row) => {
              const draft = drafts[row.provider] ?? {
                enabled: row.enabled,
                apiKey: '',
                baseUrl: row.baseUrl ?? '',
                teamIdOrSlug: ''
              }
              const testRes = testResults[row.provider]
              return (
                <form
                  key={row.provider}
                  onSubmit={(e) => handleSave(e, row)}
                  className={cn(
                    'rounded-xl border p-4 space-y-3 transition-colors',
                    draft.enabled
                      ? 'border-primary/35 bg-background/80'
                      : 'border-border/80 bg-background/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className="h-3.5 w-3.5 text-primary-text" />
                      <span className="text-xs font-semibold text-foreground">
                        {row.displayName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge dot pill tone={row.configured ? 'success' : 'neutral'}>
                        {row.configured ? 'Configured' : 'Unconfigured'}
                      </Badge>
                      <Switch
                        checked={draft.enabled}
                        onCheckedChange={(checked) =>
                          updateDraft(row.provider, { enabled: checked })
                        }
                        aria-label={`Enable ${row.displayName}`}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Input
                      type="password"
                      value={draft.apiKey}
                      onChange={(e) => updateDraft(row.provider, { apiKey: e.target.value })}
                      placeholder={
                        row.configured ? 'Key saved — enter to rotate' : 'Provider API key'
                      }
                    />
                    <Input
                      value={draft.baseUrl}
                      onChange={(e) => updateDraft(row.provider, { baseUrl: e.target.value })}
                      placeholder="Custom Base URL (optional)"
                    />
                  </div>
                  {testRes ? (
                    <p className={cn('text-xs', testRes.ok ? 'text-success' : 'text-destructive')}>
                      {testRes.ok ? `Healthy (${testRes.latencyMs}ms)` : testRes.error}
                    </p>
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => testMutation.mutate(row.provider)}
                      disabled={testMutation.isPending || !row.configured}
                    >
                      <Zap className="h-3 w-3" /> Test
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      variant="secondary"
                      disabled={saveMutation.isPending}
                    >
                      <Save className="h-3 w-3" /> Save
                    </Button>
                  </div>
                </form>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
