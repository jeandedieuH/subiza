import { cn } from '@/lib/utils'

interface PricingHeroProps {
  billingCycle: 'monthly' | 'annual'
  onBillingCycleChange: (cycle: 'monthly' | 'annual') => void
}

export function PricingHero({ billingCycle, onBillingCycleChange }: PricingHeroProps) {
  return (
    <section className="pt-14 pb-6">
      <div className="wrap max-w-3xl text-center mx-auto">
        <h1 className="display">
          Plans that fit your <em>support volume.</em>
        </h1>
        <p className="lede mx-auto mt-6 max-w-2xl">
          Pay for the workspace, not each teammate. Growth and Scale include unlimited team members,
          and Starter covers up to five.
        </p>

        <div className="mt-8 inline-flex rounded-full border fine-rule bg-card p-1.5 shadow-sm">
          {(['monthly', 'annual'] as const).map((cycle) => {
            const active = billingCycle === cycle
            return (
              <button
                key={cycle}
                type="button"
                aria-pressed={active}
                onClick={() => onBillingCycleChange(cycle)}
                className={cn(
                  'min-h-10 cursor-pointer rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {cycle === 'monthly' ? 'Monthly' : 'Annual'}
              </button>
            )
          })}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Annual billing saves 20%; monthly-equivalent prices are billed once per year.
        </p>
      </div>
    </section>
  )
}
