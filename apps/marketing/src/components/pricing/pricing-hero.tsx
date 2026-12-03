import { m } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

interface PricingHeroProps {
  billingCycle: 'monthly' | 'annual'
  onBillingCycleChange: (cycle: 'monthly' | 'annual') => void
}

export function PricingHero({ billingCycle, onBillingCycleChange }: PricingHeroProps) {
  return (
    <section className="relative overflow-hidden pt-14 pb-10 sm:pt-20 sm:pb-12">
      <div
        aria-hidden="true"
        className="surface-grid pointer-events-none absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_15%,#000_35%,transparent_100%)]"
      />
      <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />

      <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
        <Badge tone="accent" className="mb-4">
          TRANSPARENT PRICING
        </Badge>
        <h1 className="text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-5xl sm:leading-[1.1]">
          Flat workspace pricing. Unlimited seats.{' '}
          <span className="text-primary-text">$0 AI markup.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Self-host the Apache-2.0 core free forever, or let us run Subiza Cloud with zero per-seat
          penalties.
        </p>

        {/* Monthly / Annual Sliding Toggle */}
        <div className="mt-8 inline-flex items-center rounded-full border border-border bg-card p-1 shadow-sm">
          {(['monthly', 'annual'] as const).map((cycle) => {
            const active = billingCycle === cycle
            return (
              <button
                key={cycle}
                type="button"
                onClick={() => onBillingCycleChange(cycle)}
                aria-pressed={active}
                className={cn(
                  'relative rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:text-sm cursor-pointer',
                  active ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {active ? (
                  <m.span
                    layoutId="pricing-billing-pill"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 rounded-full bg-primary shadow-sm"
                  />
                ) : null}
                <span className="relative z-10 inline-flex items-center gap-2">
                  <span>{cycle === 'monthly' ? 'Monthly' : 'Annual'}</span>
                  {cycle === 'annual' ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                        active
                          ? 'bg-black/15 text-primary-foreground'
                          : 'bg-primary-subtle text-primary-text'
                      )}
                    >
                      Save 20%
                    </span>
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
