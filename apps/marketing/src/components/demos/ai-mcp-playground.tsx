import { AlertTriangle, Bot, CheckCircle2, Lock, ShieldCheck, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { AI_MCP_SCENARIOS } from '@/content/demos'
import { cn } from '@/lib/utils'

const mcpRefundSchema = z.object({
  amountUsd: z
    .number({ error: 'Enter a valid numeric amount' })
    .min(1, 'Minimum refund is $1')
    .max(100, 'Blocked by Zod guardrail: amount exceeds $100 autonomous cap')
})

export function AiMcpPlayground() {
  const [scenarioId, setScenarioId] = useState<'autonomous' | 'copilot' | 'mcp'>('mcp')
  const [piiRedacted, setPiiRedacted] = useState(true)
  const [refundAmountRaw, setRefundAmountRaw] = useState('48')

  const scenario = AI_MCP_SCENARIOS.find((item) => item.id === scenarioId) ?? AI_MCP_SCENARIOS[0]
  if (!scenario) return null

  const numericAmount = Number(refundAmountRaw)
  const guardrailResult = mcpRefundSchema.safeParse({
    amountUsd: refundAmountRaw.trim() === '' ? Number.NaN : numericAmount
  })

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-lg sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-muted/50 p-1">
          {AI_MCP_SCENARIOS.map((item) => {
            const active = item.id === scenario.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setScenarioId(item.id)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <Switch
            id="pii-redaction-toggle"
            checked={piiRedacted}
            onCheckedChange={setPiiRedacted}
          />
          <Label htmlFor="pii-redaction-toggle" className="cursor-pointer font-mono">
            Pre-LLM PII Redaction: {piiRedacted ? 'ON' : 'OFF'}
          </Label>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Inbound Prompt + RRF Pipeline */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-border bg-background/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono type-caption text-muted-foreground">
                <Lock className="h-3.5 w-3.5 text-primary-text" />
                {piiRedacted ? 'Scrubbed Context Sent to BYOK Provider' : 'Raw Unredacted Prompt'}
              </span>
              <Badge tone={piiRedacted ? 'success' : 'warning'}>
                {piiRedacted ? 'PII Masked' : 'Raw Input'}
              </Badge>
            </div>
            <p className="mt-2.5 font-mono text-xs leading-relaxed text-foreground">
              {piiRedacted ? scenario.redactedPrompt : scenario.rawPrompt}
            </p>
          </div>

          {/* Hybrid RRF Pipeline */}
          <div className="rounded-xl border border-border bg-muted/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono type-caption">
              <span className="text-foreground font-medium">Hybrid RRF Retrieval Pipeline</span>
              <span className="text-primary-text font-semibold">{scenario.rrfMs} ms target</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 font-mono type-micro">
              <div className="rounded-lg border border-border bg-background px-2.5 py-2 text-muted-foreground">
                1. halfvec HNSW Top-30
              </div>
              <div className="rounded-lg border border-border bg-background px-2.5 py-2 text-muted-foreground">
                2. tsvector + pg_trgm Top-30
              </div>
              <div className="rounded-lg border border-primary/35 bg-primary-subtle/40 px-2.5 py-2 text-primary-text">
                3. RRF Fusion (k=60)
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-primary/25 bg-primary-subtle/25 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Bot className="h-4 w-4 text-primary-text" />
                {scenario.modelTier}
              </span>
              <span className="font-mono type-caption text-success">
                Confidence {scenario.confidence.toFixed(2)}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-foreground/90">
              {scenario.outputSummary}
            </p>
            <p className="mt-2 font-mono type-micro text-muted-foreground">
              Citation: {scenario.citation}
            </p>
          </div>
        </div>

        {/* Live MCP Zod Guardrail Simulator */}
        <div className="flex flex-col justify-between rounded-xl border border-border bg-background/70 p-4 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary-text" />
                MCP Argument Guardrail
              </span>
              <Badge tone="accent">Zod Server Check</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              Even if a prompt injection tricks an LLM into requesting a $500 refund, server-side
              Zod guardrails block values exceeding policy bounds (`max: $100`).
            </p>

            <div className="mt-4 space-y-2">
              <Label htmlFor="mcp-refund-amount">
                Test <code className="font-mono">stripe.create_refund</code> amount ($ USD)
              </Label>
              <Input
                id="mcp-refund-amount"
                type="number"
                value={refundAmountRaw}
                onChange={(event) => setRefundAmountRaw(event.target.value)}
                className="font-mono"
              />
              <div className="flex gap-1.5">
                {['48', '100', '150'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRefundAmountRaw(preset)}
                    className="rounded border border-border bg-muted px-2 py-0.5 font-mono type-micro text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Try ${preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div
            aria-live="polite"
            className={cn(
              'mt-5 rounded-xl border p-3.5 text-xs',
              guardrailResult.success
                ? 'border-success/35 bg-success-subtle/50 text-foreground'
                : 'border-destructive/40 bg-destructive-subtle/55 text-foreground'
            )}
          >
            {guardrailResult.success ? (
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <div>
                  <p className="font-mono font-semibold text-success">
                    Zod Validation Passed (${guardrailResult.data.amountUsd})
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    Paused cleanly on <code className="font-mono">require_approval</code> awaiting
                    human click in inbox.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div>
                  <p className="font-mono font-semibold text-destructive">Guardrail Blocked</p>
                  <p className="mt-1 text-muted-foreground">
                    {guardrailResult.error.issues[0]?.message ?? 'Invalid refund amount'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <p className="mt-3 inline-flex items-center gap-1.5 font-mono type-micro text-subtle-foreground">
            <Sparkles className="h-3 w-3 text-primary-text" />
            $0 AI platform markup · Full ai_trace audit
          </p>
        </div>
      </div>
    </div>
  )
}
