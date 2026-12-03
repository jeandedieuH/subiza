import type { McpServerDto, McpToolPolicy } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plug, RefreshCw, Save, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createMcpServer, fetchMcpServers, syncMcpServer, updateMcpServer } from '@/lib/api'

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
    onSuccess: onSaved,
    onError: (mutationError) =>
      setError(
        mutationError instanceof Error ? mutationError.message : 'Could not save tool policies'
      )
  })

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-primary-text" />
        <p className="text-sm font-medium">Tool policies and server-side guardrails</p>
      </div>
      {server.tools.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Sync the server to discover tools before assigning policies.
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
                className="grid gap-2 rounded-md border border-border bg-background p-2 md:grid-cols-[1fr_180px]"
              >
                <div>
                  <p className="font-mono text-xs font-medium">{tool.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {tool.description || 'No description provided'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={policyTone(policy)}>{policy.replace('_', ' ')}</Badge>
                  <select
                    value={policy}
                    onChange={(event) =>
                      setPolicies((current) => ({
                        ...current,
                        [tool.name]: event.target.value as McpToolPolicy
                      }))
                    }
                    className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                    aria-label={`Policy for ${tool.name}`}
                  >
                    <option value="auto_allow">auto_allow</option>
                    <option value="require_approval">require_approval</option>
                    <option value="disabled">disabled</option>
                  </select>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <div className="space-y-2">
        <Label>Argument guardrails JSON</Label>
        <textarea
          value={guardrailsJson}
          onChange={(event) => setGuardrailsJson(event.target.value)}
          className="min-h-28 w-full rounded-md border border-border bg-background p-2 font-mono text-xs"
          placeholder='{"refund_customer":{"amount":{"type":"number","min":0.01,"max":100,"required":true}}}'
        />
        <p className="text-xs text-muted-foreground">
          Guardrails are compiled into Zod schemas on the server and enforced again after approval
          edits.
        </p>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button
        size="sm"
        onClick={() => saveMutation.mutate()}
        disabled={saveMutation.isPending}
        className="gap-2"
      >
        <Save className="h-3.5 w-3.5" />
        {saveMutation.isPending ? 'Saving...' : 'Save policies'}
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
      setName('')
      setEndpointUrl('')
      setHeadersJson('{}')
      await invalidate()
    },
    onError: (error) =>
      setFormError(error instanceof Error ? error.message : 'Could not create server')
  })

  const syncMutation = useMutation({
    mutationFn: (serverId: string) => syncMcpServer({ workspaceId: workspaceId ?? '', serverId }),
    onSuccess: invalidate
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
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <Plug className="h-5 w-5 text-primary-text" /> MCP Tool Runner
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Register Streamable HTTP or HTTP+SSE MCP servers, synchronize tool catalogs, and enforce
            approval policies.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Add MCP server</CardTitle>
            <CardDescription>
              Endpoints are validated against the SSRF guard. Use SUBIZA_SSRF_ALLOWLIST only for
              intentional internal/self-hosted tools.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Billing tools"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Transport</Label>
                <select
                  value={transport}
                  onChange={(event) =>
                    setTransport(event.target.value as 'streamable_http' | 'http_sse')
                  }
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                >
                  <option value="streamable_http">Streamable HTTP</option>
                  <option value="http_sse">HTTP + SSE</option>
                </select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Endpoint URL</Label>
                <Input
                  value={endpointUrl}
                  onChange={(event) => setEndpointUrl(event.target.value)}
                  placeholder="https://mcp.example.com/mcp"
                  required
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Auth headers JSON</Label>
                <textarea
                  value={headersJson}
                  onChange={(event) => setHeadersJson(event.target.value)}
                  className="min-h-20 w-full rounded-md border border-border bg-background p-2 font-mono text-xs"
                  placeholder='{"Authorization":"Bearer ..."}'
                />
              </div>
              {formError ? (
                <p className="text-sm text-destructive md:col-span-2">{formError}</p>
              ) : null}
              <div className="md:col-span-2">
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Adding...' : 'Add server'}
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
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>{server.name}</CardTitle>
                      <CardDescription className="font-mono">{server.endpointUrl}</CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge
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
                        size="sm"
                        onClick={() => syncMutation.mutate(server.id)}
                        disabled={syncMutation.isPending}
                        className="gap-1"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Sync tools
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    {server.tools.length} cached tools · transport {server.transport}
                    {server.lastSyncedAt
                      ? ` · synced ${new Date(server.lastSyncedAt).toLocaleString()}`
                      : ''}
                  </p>
                  {server.lastError ? (
                    <p className="mt-2 text-sm text-destructive">{server.lastError}</p>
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
            <Card>
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                No MCP servers registered yet.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
