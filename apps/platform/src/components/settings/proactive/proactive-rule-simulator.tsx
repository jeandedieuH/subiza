import { Trans, useLingui } from '@lingui/react/macro'
import { explainProactiveRules, type ProactiveTriggerDto } from '@subiza/shared'
import { CheckCircle2, FlaskConical, MinusCircle, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

function parseAttributePairs(raw: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const segment of raw.split(',')) {
    const eqIdx = segment.indexOf('=')
    if (eqIdx <= 0) continue
    const key = segment.slice(0, eqIdx).trim()
    const val = segment.slice(eqIdx + 1).trim()
    if (!key) continue
    if (val === 'true') out[key] = true
    else if (val === 'false') out[key] = false
    else if (val !== '' && !Number.isNaN(Number(val))) out[key] = Number(val)
    else out[key] = val
  }
  return out
}

export interface ProactiveRuleSimulatorProps {
  triggers: ProactiveTriggerDto[]
}

/**
 * Interactive visitor simulator using @subiza/shared's exact `explainProactiveRules`
 * matcher so admins can test URL, dwell-time, event, and attribute combinations live.
 */
export function ProactiveRuleSimulator({ triggers }: ProactiveRuleSimulatorProps) {
  const { t } = useLingui()
  const [pageUrl, setPageUrl] = useState('https://example.com/pricing')
  const [dwellSeconds, setDwellSeconds] = useState('25')
  const [eventsRaw, setEventsRaw] = useState('pricing_viewed')
  const [attrsRaw, setAttrsRaw] = useState('plan=starter')

  const results = useMemo(() => {
    const context = {
      pageUrl: pageUrl.trim(),
      timeOnPageSeconds: Math.max(0, Number(dwellSeconds) || 0),
      events: eventsRaw
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean),
      attributes: parseAttributePairs(attrsRaw)
    }

    const sorted = [...triggers].sort((a, b) => a.priority - b.priority)
    let winningId: string | null = null
    const evaluated = sorted.map((trigger) => {
      const evaluation = explainProactiveRules({ rules: trigger.rules, context })
      const eligible = trigger.enabled && evaluation.matched
      if (eligible && !winningId) winningId = trigger.id
      return { trigger, evaluation, eligible }
    })
    return { winningId, evaluated }
  }, [attrsRaw, dwellSeconds, eventsRaw, pageUrl, triggers])

  const winner = results.evaluated.find((item) => item.trigger.id === results.winningId)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-primary-text" />
          <Trans>Live Rule Simulator</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Simulate a visitor session to see which trigger wins by priority and why others match or
            skip.
          </Trans>
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="sim-url">
              <Trans>Visitor Page URL</Trans>
            </Label>
            <Input
              id="sim-url"
              value={pageUrl}
              onChange={(e) => setPageUrl(e.target.value)}
              placeholder="https://example.com/pricing"
              className="font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sim-dwell">
              <Trans>Seconds on page</Trans>
            </Label>
            <Input
              id="sim-dwell"
              type="number"
              min={0}
              value={dwellSeconds}
              onChange={(e) => setDwellSeconds(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sim-events">
              <Trans>Tracked events</Trans>
            </Label>
            <Input
              id="sim-events"
              value={eventsRaw}
              onChange={(e) => setEventsRaw(e.target.value)}
              placeholder="pricing_viewed"
            />
          </div>
          <div className="space-y-1 sm:col-span-2 lg:col-span-4">
            <Label htmlFor="sim-attrs">
              <Trans>Visitor attributes (key=value, comma-separated)</Trans>
            </Label>
            <Input
              id="sim-attrs"
              value={attrsRaw}
              onChange={(e) => setAttrsRaw(e.target.value)}
              placeholder="plan=starter, trial=true"
              className="font-mono"
            />
          </div>
        </div>

        {/* Winning Trigger Summary */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            winner ? 'border-success/40 bg-success-subtle/35' : 'border-border/80 bg-background/60'
          }`}
        >
          {winner ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <span className="font-semibold text-foreground">
                  <Trans comment="Simulator banner showing the winning proactive trigger">
                    Would fire: {winner.trigger.name}
                  </Trans>
                </span>
              </div>
              <Badge pill tone="success">
                <Trans comment="Priority number on winning simulated trigger">
                  Priority {winner.trigger.priority}
                </Trans>
              </Badge>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-muted-foreground">
              <MinusCircle className="h-4 w-4 text-subtle-foreground" />
              <span>
                <Trans>No enabled trigger matches this simulated visitor.</Trans>
              </span>
            </div>
          )}
        </div>

        {/* Per-trigger breakdown */}
        {results.evaluated.length > 0 ? (
          <div className="space-y-1.5">
            {results.evaluated.map(({ trigger, evaluation, eligible }) => {
              const isWinner = trigger.id === results.winningId
              return (
                <div
                  key={trigger.id}
                  className="rounded-lg border border-border/70 bg-background/50 px-3 py-2 space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {trigger.name}{' '}
                      <span className="font-mono text-[10px] text-subtle-foreground">
                        (P{trigger.priority})
                      </span>
                    </span>
                    {!trigger.enabled ? (
                      <Badge tone="neutral">{t`Disabled`}</Badge>
                    ) : isWinner ? (
                      <Badge tone="success">{t`Winner`}</Badge>
                    ) : eligible ? (
                      <Badge tone="info">{t`Matched (lower priority)`}</Badge>
                    ) : (
                      <Badge tone="neutral">{t`Not matched`}</Badge>
                    )}
                  </div>
                  {evaluation.reasons.length > 0 ? (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      {evaluation.reasons.map((reason) => (
                        <li key={reason.rule} className="inline-flex items-center gap-1">
                          {reason.passed ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0 text-success" />
                          ) : (
                            <XCircle className="h-3 w-3 shrink-0 text-destructive" />
                          )}
                          <span>{reason.detail}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      <Trans>Matches all visitors (no filters configured)</Trans>
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
