import { Link } from '@tanstack/react-router'
import { ArrowRight, Calculator, Sparkles } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { AI_ECONOMICS_CONTENT } from '@/content/landing'
import { cn } from '@/lib/utils'

export function AiEconomicsSpotlight() {
  return (
    <SectionShell withTopBorder withGrid>
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-6">
          <p className="mb-3 font-mono text-xs font-medium tracking-[0.12em] uppercase text-primary-text">
            {AI_ECONOMICS_CONTENT.eyebrow}
          </p>
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl sm:leading-[1.14]">
            {AI_ECONOMICS_CONTENT.title}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            {AI_ECONOMICS_CONTENT.description}
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              to="/pricing"
              hash="calculator"
              className={cn(buttonVariants({ variant: 'primary', size: 'md' }))}
            >
              <Calculator className="h-4 w-4" />
              Customize in Savings Calculator
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/pricing" className={cn(buttonVariants({ variant: 'ghost', size: 'md' }))}>
              Compare all plans →
            </Link>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-primary/35 bg-card p-6 shadow-lg sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
              <span className="font-mono type-caption text-muted-foreground">
                Scenario: {AI_ECONOMICS_CONTENT.previewAssumption}
              </span>
              <Badge tone="accent">
                <Sparkles className="h-3 w-3" />
                Zero AI Markup
              </Badge>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <p className="font-mono type-caption text-muted-foreground">
                  Legacy Seat + Resolution Fee
                </p>
                <p className="mt-2 tabular-nums text-3xl font-semibold tracking-tight text-muted-foreground line-through decoration-destructive/60">
                  {AI_ECONOMICS_CONTENT.legacyMonthly}
                  <span className="text-sm font-normal">/mo</span>
                </p>
                <p className="mt-1.5 type-caption text-subtle-foreground">
                  ~$89/seat + $0.99 per AI reply
                </p>
              </div>

              <div className="rounded-xl border border-primary/40 bg-primary-subtle/40 p-4">
                <p className="font-mono type-caption text-primary-text">Subiza Growth + BYOK</p>
                <p className="mt-2 tabular-nums text-3xl font-semibold tracking-tight text-foreground">
                  {AI_ECONOMICS_CONTENT.subizaMonthly}
                  <span className="text-sm font-normal text-muted-foreground">/mo</span>
                </p>
                <p className="mt-1.5 type-caption text-muted-foreground">
                  {AI_ECONOMICS_CONTENT.subizaBreakdown}
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between rounded-xl border border-primary/30 bg-primary-subtle px-4 py-3">
              <span className="text-sm font-medium text-foreground">Estimated net savings</span>
              <span className="tabular-nums font-mono text-base font-semibold text-primary-text">
                {AI_ECONOMICS_CONTENT.annualSavings}
              </span>
            </div>
          </div>
        </div>
      </div>
    </SectionShell>
  )
}
