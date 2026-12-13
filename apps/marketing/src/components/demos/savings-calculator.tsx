import { ArrowRight, Calculator } from 'lucide-react'
import { useState } from 'react'
import { SectionShell } from '@/components/layout/section-shell'
import { buttonVariants } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { CALCULATOR_DEFAULTS, calculateSavings } from '@/content/pricing'
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString('en-US')}`
}

export function SavingsCalculator() {
  const [seats, setSeats] = useState<number>(CALCULATOR_DEFAULTS.seats)
  const [resolutions, setResolutions] = useState<number>(CALCULATOR_DEFAULTS.resolutions)
  const [modelTier, setModelTier] = useState<'fast' | 'reasoning'>('fast')

  const result = calculateSavings({ seats, resolutions, modelTier })

  return (
    <SectionShell
      id="calculator"
      withTopBorder
      eyebrow="Illustrative monthly-billing example"
      title="Compare your support costs."
      description="Adjust team size and monthly AI volume to compare a common per-seat, per-resolution billing model with Subiza Cloud plus your own AI provider cost. This is an example, not a savings promise."
    >
      <div className="grid grid-cols-1 gap-8 rounded-2xl border border-border bg-card p-6 shadow-lg sm:p-8 lg:grid-cols-12">
        {/* Left Inputs */}
        <div className="space-y-7 lg:col-span-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="calc-seats-slider" className="text-sm">
                People who need inbox access
              </Label>
              <span className="rounded-md border border-border bg-muted px-2.5 py-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                {seats} seats
              </span>
            </div>
            <Slider
              id="calc-seats-slider"
              aria-label="Support and engineering seats"
              min={1}
              max={100}
              step={1}
              value={[seats]}
              onValueChange={(values) => {
                const next = values[0]
                if (typeof next === 'number') setSeats(next)
              }}
            />
            <div className="flex justify-between font-mono type-micro text-subtle-foreground">
              <span>1 seat</span>
              <span>50 seats</span>
              <span>100 seats</span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="calc-resolutions-slider" className="text-sm">
                Monthly AI-assisted resolutions
              </Label>
              <span className="rounded-md border border-border bg-muted px-2.5 py-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                {resolutions.toLocaleString('en-US')} / mo
              </span>
            </div>
            <Slider
              id="calc-resolutions-slider"
              aria-label="Monthly AI resolutions"
              min={0}
              max={25000}
              step={250}
              value={[resolutions]}
              onValueChange={(values) => {
                const next = values[0]
                if (typeof next === 'number') setResolutions(next)
              }}
            />
            <div className="flex justify-between font-mono type-micro text-subtle-foreground">
              <span>0</span>
              <span>12,500</span>
              <span>25,000</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <span className="block text-sm font-medium text-foreground">AI cost assumption</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setModelTier('fast')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-colors cursor-pointer',
                  modelTier === 'fast'
                    ? 'border-primary/60 bg-primary-subtle/40 text-foreground'
                    : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
                )}
              >
                <p className="text-xs font-semibold">Lower-cost models (~$0.004/res)</p>
                <p className="mt-0.5 font-mono type-micro text-muted-foreground">
                  GPT-4o-mini · Haiku · Gemini Flash
                </p>
              </button>
              <button
                type="button"
                onClick={() => setModelTier('reasoning')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-colors cursor-pointer',
                  modelTier === 'reasoning'
                    ? 'border-primary/60 bg-primary-subtle/40 text-foreground'
                    : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
                )}
              >
                <p className="text-xs font-semibold">Higher-reasoning models (~$0.015/res)</p>
                <p className="mt-0.5 font-mono type-micro text-muted-foreground">
                  Claude Sonnet · GPT-4.1 · Gemini Pro
                </p>
              </button>
            </div>
          </div>
        </div>

        {/* Right Comparison Readout */}
        <div className="flex flex-col justify-between rounded-xl border border-border bg-background/70 p-5 sm:p-6 lg:col-span-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <span className="inline-flex items-center gap-1.5 font-mono type-caption text-muted-foreground">
                <Calculator className="h-3.5 w-3.5 text-primary-text" />
                Example Cloud plan: {result.recommendedPlanName}
              </span>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <p className="font-mono type-caption text-muted-foreground">
                  Per-seat billing example
                </p>
                <p className="mt-2 tabular-nums text-2xl font-semibold text-muted-foreground line-through decoration-destructive/60 sm:text-3xl">
                  {formatUsd(result.legacyTotalMonthly)}
                  <span className="text-xs font-normal">/mo</span>
                </p>
                <p className="mt-1.5 font-mono type-micro text-subtle-foreground">
                  ${CALCULATOR_DEFAULTS.legacyPerSeatMonthly}/seat + $
                  {CALCULATOR_DEFAULTS.legacyPerResolutionUsd}/AI resolution
                </p>
              </div>

              <div className="rounded-xl border border-primary/45 bg-primary-subtle/35 p-4">
                <p className="font-mono type-caption text-primary-text">
                  Subiza {result.recommendedPlanName} + provider cost
                </p>
                <p
                  data-testid="calculator-subiza-monthly"
                  className="mt-2 tabular-nums text-2xl font-semibold text-foreground sm:text-3xl"
                >
                  {formatUsd(result.subizaTotalMonthly)}
                  <span className="text-xs font-normal text-muted-foreground">/mo</span>
                </p>
                <p className="mt-1.5 font-mono type-micro text-muted-foreground">
                  {formatUsd(result.subizaBaseMonthly)} workspace +{' '}
                  {formatUsd(result.byokAiMonthly)} estimated provider cost
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/35 bg-primary-subtle px-4 py-3.5">
              <div>
                <p className="text-xs font-medium text-foreground">
                  Illustrative annual difference
                </p>
                <p className="font-mono type-micro text-muted-foreground">
                  {formatUsd(result.monthlySavings)} difference per month
                </p>
              </div>
              <p
                data-testid="calculator-annual-savings"
                aria-live="polite"
                className="tabular-nums font-mono text-2xl font-semibold text-primary-text sm:text-3xl"
              >
                {formatUsd(result.annualSavings)}
                <span className="text-xs font-normal">/yr</span>
              </p>
            </div>

            <a
              href={getPlatformUrl(`/signup?plan=${result.recommendedPlanName.toLowerCase()}`)}
              className={cn(
                buttonVariants({ variant: 'primary', size: 'lg' }),
                'w-full whitespace-normal text-center'
              )}
            >
              {siteConfig.signupEnabled
                ? `Start with ${result.recommendedPlanName} on Cloud`
                : 'Sign in to Subiza'}
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>
    </SectionShell>
  )
}
