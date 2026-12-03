import type { McpServerDto, McpToolPolicy } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plug, Plus, RefreshCw, Save, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { createMcpServer, fetchMcpServers, syncMcpServer, updateMcpServer } from '@/lib/api'
import { toast } from '@/stores/toast-store'

function parseHeaders(value: string): Record<string, string> {
  if (!value.trim()) return {}
  const parsed = JSON.parse(value) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('Headers must be a JSON object')
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).map(([key, item]) => [key, String(item)])
  )
}

function policyTone(policy: McpToolPolicy): 'success' | 'warning' | 'destructive' {
  if (policy === 'auto_allow') return 'success'
  if (policy === 'require_approval') return 'warning'
  return 'destructive'
}

function ToolPolicyEditor({
  workspaceId,
  server,
  onSaved
}: {
  workspaceId: string
  server: McpServerDto
  onSaved: () => Promise<void>
}) {
  const [policies, setPolicies] = useState(server.toolPolicies)
  const [guardrailsJson, setGuardrailsJson] = useState(
    JSON.stringify(server.argGuardrails, null, 2)
  )
  const [error, setError] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => {
      let guardrails: unknown
      try {
        guardrails = guardrailsJson.trim() ? JSON.parse(guardrailsJson) : {}
      } catch {
        throw new Error('Guardrails must be valid JSON')
      }
      return updateMcpServer({
        workspaceId,
        serverId: server.id,
        data: { toolPolicies: policies, argGuardrails: guardrails as never }
      })
    },
    onSuccess: async () => {
      setError(null)
      toast.success('MCP policies saved', server.name)
      await onSaved()
    },
    onError: (mutationError) => {
      const msg =
        mutationError instanceof Error ? mutationError.message : 'Could not save tool policies'
      setError(msg)
      toast.error('Policy update failed', msg)
    }
  })

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-border/80 bg-muted/35 p-4">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-primary-text" />
        <p className="text-xs font-semibold text-foreground">
          Tool policies &amp; server-side guardrails
        </p>
      </div>
      {server.tools.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Sync the server to discover tools before assigning execution policies.
        </p>
      ) : (
        <div className="space-y-2">
          {server.tools.map((tool) => {
            const policy =
              policies[tool.name] ??
              ((tool.annotations.readOnlyHint === true
                ? 'auto_allow'
                : 'require_approval') as McpToolPolicy)
            return (
              <div
                key={tool.name}
                className="grid items-center gap-3 rounded-lg border border-border/80 bg-background/80 p-3 md:grid-cols-[1fr_240px]"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-foreground">{tool.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {tool.description || 'No description provided'}
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Badge pill tone={policyTone(policy)}>
                    {policy.replace('_', ' ')}
                  </Badge>
                  <div className="w-36">
                    <Select
                      value={policy}
                      onChange={(event) =>
                        setPolicies((current) => ({
                          ...current,
                          [tool.name]: event.target.value as McpToolPolicy
                        }))
                      }
                      className="h-8"
                      aria-label={`Policy for ${tool.name}`}
                    >
                      <option value="auto_allow">auto_allow</option>
                      <option value="require_approval">require_approval</option>
                      <option value="disabled">disabled</option>
                    </Select>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <div className="space-y-1.5">
        <Label>Argument guardrails JSON</Label>
        <Textarea
          mono
          value={guardrailsJson}
          onChange={(event) => setGuardrailsJson(event.target.value)}
          className="min-h-28"
          placeholder='{"refund_customer":{"amount":{"type":"number","min":0.01,"max":100,"required":true}}}'
        />
        <p className="type-caption text-muted-foreground">
          Guardrails are compiled into Zod schemas on the server and re-validated after approval
          edits.
        </p>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <Button size="sm" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
        <Save className="h-3.5 w-3.5" />
        {saveMutation.isPending ? 'Saving...' : 'Save Policies'}
      </Button>
    </div>
  )
}

export function McpSettingsPanel({ workspaceId }: { workspaceId: string | null }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [endpointUrl, setEndpointUrl] = useState('')
  const [transport, setTransport] = useState<'streamable_http' | 'http_sse'>('streamable_http')
  const [headersJson, setHeadersJson] = useState('{}')
  const [formError, setFormError] = useState<string | null>(null)

  const serversQuery = useQuery({
    queryKey: ['mcp-servers', workspaceId],
    queryFn: () => fetchMcpServers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['mcp-servers', workspaceId] })
  }

  const createMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error('Workspace not selected')
      return createMcpServer({
        workspaceId,
        data: {
          name: name.trim(),
          transport,
          endpointUrl: endpointUrl.trim(),
          authHeaders: parseHeaders(headersJson),
          toolPolicies: {},
          argGuardrails: {}
        }
      })
    },
    onSuccess: async () => {
      toast.success('MCP server registered', name.trim())
      setName('')
      setEndpointUrl('')
      setHeadersJson('{}')
      await invalidate()
    },
    onError: (error) => {
      const msg = error instanceof Error ? error.message : 'Could not create server'
      setFormError(msg)
      toast.error('Failed to add MCP server', msg)
    }
  })

  const syncMutation = useMutation({
    mutationFn: (serverId: string) => syncMcpServer({ workspaceId: workspaceId ?? '', serverId }),
    onSuccess: async () => {
      toast.success('Tool catalog synced')
      await invalidate()
    },
    onError: (err) => toast.error('Sync failed', err.message)
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setFormError(null)
    try {
      parseHeaders(headersJson)
      createMutation.mutate()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Headers must be valid JSON')
    }
  }

  if (!workspaceId) return null

  return (
    <PageShell>
      <PageHeader
        title="MCP Tool Runner"
        description="Register Streamable HTTP or HTTP+SSE MCP servers, synchronize tool catalogs, and enforce approval policies."
        badge={
          <Badge dot pill tone="accent">
            SSRF Guarded
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        <Card>
          <CardHeader>
            <CardTitle>Register MCP Server</CardTitle>
            <CardDescription>
              Endpoints are validated against the SSRF guard. Use{' '}
              <code className="font-mono">SUBIZA_SSRF_ALLOWLIST</code> for intentional internal
              services.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-3.5 md:grid-cols-2">
              <div>
                <Label>Name</Label>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Billing tools"
                  required
                />
              </div>
              <div>
                <Label>Transport</Label>
                <Select
                  value={transport}
                  onChange={(event) =>
                    setTransport(event.target.value as 'streamable_http' | 'http_sse')
                  }
                >
                  <option value="streamable_http">Streamable HTTP</option>
                  <option value="http_sse">HTTP + SSE</option>
                </Select>
              </div>
              <div className="md:col-span-2">
                <Label>Endpoint URL</Label>
                <Input
                  value={endpointUrl}
                  onChange={(event) => setEndpointUrl(event.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  className="font-mono"
                  required
                />
              </div>
              <div className="md:col-span-2">
                <Label>Auth headers JSON</Label>
                <Textarea
                  mono
                  value={headersJson}
                  onChange={(event) => setHeadersJson(event.target.value)}
                  className="min-h-20"
                  placeholder='{"Authorization":"Bearer ..."}'
                />
              </div>
              {formError ? (
                <p className="text-xs text-destructive md:col-span-2">{formError}</p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={createMutation.isPending}>
                  <Plus className="h-3.5 w-3.5" />
                  {createMutation.isPending ? 'Adding...' : 'Add MCP Server'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          {serversQuery.data?.servers.length ? (
            serversQuery.data.servers.map((server) => (
              <Card key={server.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Plug className="h-4 w-4 text-primary-text" />
                        {server.name}
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono">
                        {server.endpointUrl}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
                        dot
                        pill
                        tone={
                          server.healthStatus === 'healthy'
                            ? 'success'
                            : server.healthStatus === 'error'
                              ? 'destructive'
                              : 'neutral'
                        }
                      >
                        {server.healthStatus}
                      </Badge>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => syncMutation.mutate(server.id)}
                        disabled={syncMutation.isPending}
                      >
                        <RefreshCw className="h-3 w-3" />
                        Sync tools
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">
                    {server.tools.length} cached tools · transport{' '}
                    <span className="font-mono text-foreground/90">{server.transport}</span>
                    {server.lastSyncedAt
                      ? ` · synced ${new Date(server.lastSyncedAt).toLocaleString()}`
                      : ''}
                  </p>
                  {server.lastError ? (
                    <p className="mt-2 text-xs text-destructive">{server.lastError}</p>
                  ) : null}
                  <ToolPolicyEditor
                    workspaceId={workspaceId}
                    server={server}
                    onSaved={invalidate}
                  />
                </CardContent>
              </Card>
            ))
          ) : (
            <EmptyState
              icon={<Plug className="h-4 w-4" />}
              title="No MCP servers registered yet"
              description="Connect your first MCP server above to expose safe, policy-gated tools to the AI agent."
            />
          )}
        </div>
      </PageContent>
    </PageShell>
  )
}
