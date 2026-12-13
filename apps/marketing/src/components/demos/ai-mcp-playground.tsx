import { AlertTriangle, Bot, CheckCircle2, Lock, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { z } from 'zod'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { AI_MCP_SCENARIOS } from '@/content/demos'
import { cn } from '@/lib/utils'

const mcpRefundSchema = z.object({
  amountUsd: z
    .number({ error: 'Enter a valid refund amount' })
    .min(1, 'Enter at least $1')
    .max(100, 'Outside the refund policy')
})

const REVIEW_GUIDANCE = {
  autonomous:
    'AI can answer from the help center, but the customer still sees a consistent support conversation. Teammates can step in whenever the answer needs judgment.',
  copilot:
    'AI prepares a draft for the teammate. A person chooses what to edit, what to send, and when to ask the customer for missing details.',
  mcp: 'A refund changes money movement, so the action pauses for human review before anything is sent or executed.'
} as const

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
  const actionHeading = scenario.id === 'mcp' ? 'Suggested action' : 'Suggested reply'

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
                aria-pressed={active}
                className={cn(
                  'min-h-11 rounded-md px-3 text-sm font-medium transition-colors cursor-pointer',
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

        <div className="flex min-h-11 items-center gap-2.5">
          <Switch
            id="pii-redaction-toggle"
            checked={piiRedacted}
            onCheckedChange={setPiiRedacted}
            aria-label="Hide personal details"
          />
          <Label htmlFor="pii-redaction-toggle" className="cursor-pointer text-sm">
            Hide personal details
          </Label>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-border bg-background/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Lock className="h-4 w-4 text-primary-text" aria-hidden="true" />
                Customer message
              </span>
              <span className="text-sm text-muted-foreground">
                {piiRedacted ? 'Personal details hidden' : 'Original message'}
              </span>
            </div>
            <p className="mt-2.5 text-sm leading-relaxed text-foreground">
              {piiRedacted ? scenario.redactedPrompt : scenario.rawPrompt}
            </p>
          </div>

          <div className="rounded-xl border border-primary/25 bg-primary-subtle/25 p-4">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Bot className="h-4 w-4 text-primary-text" aria-hidden="true" />
              {actionHeading}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-foreground/90">
              {scenario.outputSummary}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">Source: {scenario.citation}</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-border bg-background/70 p-4 sm:p-5 lg:col-span-5">
          {scenario.id === 'mcp' ? (
            <>
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <ShieldCheck className="h-4 w-4 text-primary-text" aria-hidden="true" />
                  Refund review
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Refund limit: $100. Try an amount to see what a teammate would review.
                </p>

                <div className="mt-4 space-y-2">
                  <Label htmlFor="mcp-refund-amount">Test refund amount ($ USD)</Label>
                  <Input
                    id="mcp-refund-amount"
                    type="number"
                    min="1"
                    max="100"
                    step="0.01"
                    value={refundAmountRaw}
                    onChange={(event) => setRefundAmountRaw(event.target.value)}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {['48', '100', '150'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRefundAmountRaw(preset)}
                        aria-pressed={refundAmountRaw === preset}
                        className="min-h-11 rounded-md border border-border bg-muted px-3 text-sm text-muted-foreground hover:text-foreground cursor-pointer"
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
                  'mt-5 rounded-xl border p-3.5 text-sm',
                  guardrailResult.success
                    ? 'border-success/35 bg-success-subtle/50 text-foreground'
                    : 'border-destructive/40 bg-destructive-subtle/55 text-foreground'
                )}
              >
                {guardrailResult.success ? (
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    <div>
                      <p className="font-semibold text-success">
                        Ready for review (${guardrailResult.data.amountUsd})
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        A teammate still approves the refund before it is sent.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    <div>
                      <p className="font-semibold text-destructive">Outside the refund policy</p>
                      <p className="mt-1 text-muted-foreground">
                        {guardrailResult.error.issues[0]?.code === 'too_big'
                          ? 'This example allows refunds up to $100.'
                          : (guardrailResult.error.issues[0]?.message ??
                            'Enter a valid refund amount')}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary-text" aria-hidden="true" />
                Human review
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {REVIEW_GUIDANCE[scenario.id]}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
