import { useMutation, useQuery } from '@tanstack/react-query'
import { Play, Sparkles } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { fetchAdminModels, runAdminPlayground } from '@/lib/admin-api'
import { toast } from '@/stores/toast-store'

export function PlaygroundTab() {
  const [modelRef, setModelRef] = useState('gateway:openai/gpt-4.1-mini')
  const [fallbackRef, setFallbackRef] = useState('')
  const [mode, setMode] = useState<'router' | 'support_agent' | 'copilot'>('support_agent')
  const [customerMessage, setCustomerMessage] = useState(
    'Hi, how do I reset my workspace API key and does it invalidate active webhook deliveries?'
  )
  const [knowledgeExcerpt, setKnowledgeExcerpt] = useState(
    'Workspace API keys (szk_...) can be rotated anytime from Settings -> Developer. Existing webhook signing secrets remain unchanged when rotating API keys.'
  )
  const [systemPrompt, setSystemPrompt] = useState('')

  const modelsQuery = useQuery({
    queryKey: ['admin-models'],
    queryFn: fetchAdminModels
  })

  const runMutation = useMutation({
    mutationFn: () =>
      runAdminPlayground({
        modelRef,
        fallbackModelRefs: fallbackRef ? [fallbackRef] : [],
        mode,
        customerMessage,
        knowledgeExcerpt,
        systemPrompt,
        temperature: mode === 'router' ? 0 : 0.2,
        maxOutputTokens: 1500
      }),
    onError: (err) => toast.error('Playground execution error', err.message)
  })

  function handleRun(event: FormEvent) {
    event.preventDefault()
    runMutation.mutate()
  }

  const chatModels = (modelsQuery.data?.models ?? []).filter((m) => m.kind === 'chat')
  const result = runMutation.data

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Live Model Playground</CardTitle>
          <CardDescription>
            Dry-run any configured model against Subiza&apos;s strict Zod structured output
            contracts before promoting it to production traffic.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRun} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Target Model</Label>
                <Select value={modelRef} onChange={(e) => setModelRef(e.target.value)}>
                  {chatModels.map((m) => (
                    <option key={m.id} value={m.modelRef}>
                      {m.displayName}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Contract Mode</Label>
                <Select
                  value={mode}
                  onChange={(e) =>
                    setMode(e.target.value as 'router' | 'support_agent' | 'copilot')
                  }
                >
                  <option value="router">router_output</option>
                  <option value="support_agent">support_agent_output</option>
                  <option value="copilot">copilot_draft_output</option>
                </Select>
              </div>
            </div>

            <div>
              <Label>Optional Fallback Model</Label>
              <Select value={fallbackRef} onChange={(e) => setFallbackRef(e.target.value)}>
                <option value="">None</option>
                {chatModels.map((m) => (
                  <option key={m.id} value={m.modelRef}>
                    {m.displayName} ({m.modelRef})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>Sample Customer Message</Label>
              <Textarea
                value={customerMessage}
                onChange={(e) => setCustomerMessage(e.target.value)}
                className="min-h-24"
                required
              />
            </div>

            <div>
              <Label>Sample KB Snippet (optional)</Label>
              <Textarea
                value={knowledgeExcerpt}
                onChange={(e) => setKnowledgeExcerpt(e.target.value)}
                className="min-h-20"
              />
            </div>

            <div>
              <Label>Additional System Prompt (optional)</Label>
              <Input
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Keep answers concise and friendly..."
              />
            </div>

            <Button type="submit" disabled={runMutation.isPending}>
              <Play className="h-3.5 w-3.5" />
              {runMutation.isPending ? 'Executing via AI SDK...' : 'Run Structured Test'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Structured Output &amp; Telemetry</CardTitle>
              <CardDescription>
                Validated response, latency, token counts, and cost.
              </CardDescription>
            </div>
            {result ? (
              <Badge dot pill tone={result.ok ? 'success' : 'destructive'}>
                {result.ok ? 'Schema Valid' : 'Failed'}
              </Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {result ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-border/80 bg-background/60 p-2.5">
                  <p className="type-micro uppercase text-subtle-foreground">Latency</p>
                  <p className="mt-1 font-mono text-xs font-semibold">{result.latencyMs}ms</p>
                </div>
                <div className="rounded-lg border border-border/80 bg-background/60 p-2.5">
                  <p className="type-micro uppercase text-subtle-foreground">Tokens</p>
                  <p className="mt-1 font-mono text-xs font-semibold">
                    {result.inputTokens}+{result.outputTokens}
                  </p>
                </div>
                <div className="rounded-lg border border-border/80 bg-background/60 p-2.5">
                  <p className="type-micro uppercase text-subtle-foreground">Est. Cost</p>
                  <p className="mt-1 font-mono text-xs font-semibold">
                    {result.estimatedCostUsd === null
                      ? '—'
                      : `$${result.estimatedCostUsd.toFixed(6)}`}
                  </p>
                </div>
                <div className="rounded-lg border border-border/80 bg-background/60 p-2.5">
                  <p className="type-micro uppercase text-subtle-foreground">Fallback</p>
                  <p className="mt-1 font-mono text-xs font-semibold">
                    {result.fallbackUsed ? 'Yes' : 'Primary'}
                  </p>
                </div>
              </div>

              {result.error ? (
                <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
                  {result.error}
                </div>
              ) : (
                <pre className="max-h-[420px] overflow-auto rounded-xl border border-border/80 bg-muted/60 p-3.5 font-mono type-caption text-foreground">
                  {JSON.stringify(result.output, null, 2)}
                </pre>
              )}
            </>
          ) : (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border/80 p-6 text-center text-xs text-muted-foreground">
              <Sparkles className="mb-2 h-5 w-5 text-primary-text" />
              Run a test on the left to inspect live model output and latency.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
