import { ArrowRight, Check, Copy, Sparkles, Terminal } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { CLOUD_TIERS, SELF_HOSTED_TIER } from '@/content/pricing'
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'
import { useModalStore } from '@/stores/modal-store'

interface PricingCardsProps {
  billingCycle: 'monthly' | 'annual'
}

export function PricingCards({ billingCycle }: PricingCardsProps) {
  const openContactModal = useModalStore((state) => state.openContactModal)
  const [copiedCmd, setCopiedCmd] = useState(false)

  async function handleCopyCommand() {
    try {
      await navigator.clipboard.writeText(SELF_HOSTED_TIER.command)
      setCopiedCmd(true)
      setTimeout(() => setCopiedCmd(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <section className="pb-16 sm:pb-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Cloud 4-Column Tier Grid */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
          {CLOUD_TIERS.map((tier) => {
            const activePrice =
              billingCycle === 'annual' ? tier.annualMonthlyPrice : tier.monthlyPrice
            const isHighlighted = Boolean(tier.highlighted)

            return (
              <article
                key={tier.id}
                data-testid={`pricing-card-${tier.id}`}
                className={cn(
                  'relative flex flex-col justify-between rounded-2xl border bg-card p-6 transition-colors',
                  isHighlighted
                    ? 'border-primary/60 shadow-lg ring-1 ring-primary/25'
                    : 'border-border'
                )}
              >
                {isHighlighted ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary to-transparent"
                  />
                ) : null}

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      {tier.name}
                    </h2>
                    {isHighlighted ? (
                      <Badge tone="accent">
                        <Sparkles className="h-3 w-3" />
                        Most Popular
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-2 min-h-10 text-sm text-muted-foreground">{tier.tagline}</p>

                  <div className="mt-5 border-b border-border pb-5">
                    {activePrice !== null ? (
                      <div className="flex items-baseline gap-1.5">
                        <span
                          data-testid={`price-value-${tier.id}`}
                          className="tabular-nums text-4xl font-semibold tracking-[-0.03em] text-foreground"
                        >
                          ${activePrice}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">/ month</span>
                      </div>
                    ) : (
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-semibold tracking-[-0.03em] text-foreground">
                          Custom
                        </span>
                      </div>
                    )}
                    <p className="mt-1.5 font-mono type-micro text-subtle-foreground">
                      {activePrice === null
                        ? 'Annual contract · Dedicated SLA'
                        : activePrice === 0
                          ? 'Free forever · No card required'
                          : billingCycle === 'annual'
                            ? 'Billed annually (20% off)'
                            : 'Flat workspace fee · Billed monthly'}
                    </p>
                  </div>

                  <ul className="mt-5 space-y-2.5">
                    {tier.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2.5 text-sm text-foreground/90"
                      >
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 pt-2">
                  {tier.ctaPlanQuery ? (
                    <a
                      href={getPlatformUrl(`/signup?plan=${tier.ctaPlanQuery}`)}
                      className={cn(
                        buttonVariants({
                          variant: isHighlighted ? 'primary' : 'secondary',
                          size: 'md'
                        }),
                        'w-full'
                      )}
                    >
                      {tier.ctaLabel}
                      <ArrowRight className="h-4 w-4" />
                    </a>
                  ) : (
                    <Button
                      variant="secondary"
                      size="md"
                      className="w-full"
                      onClick={() =>
                        openContactModal({
                          interest: tier.contactInterest ?? 'Subiza Cloud Enterprise',
                          source: `pricing-card-${tier.id}`
                        })
                      }
                    >
                      {tier.ctaLabel}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>

        {/* Full-Width Self-Hosted Apache-2.0 Banner */}
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-md sm:p-8">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Badge tone="accent">{SELF_HOSTED_TIER.badge}</Badge>
              <h2 className="mt-3 text-2xl font-semibold tracking-[-0.025em] text-foreground">
                {SELF_HOSTED_TIER.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                {SELF_HOSTED_TIER.description}
              </p>
              <button
                type="button"
                onClick={() =>
                  openContactModal({
                    interest: 'Self-Hosted /ee License',
                    source: 'self-hosted-banner'
                  })
                }
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary-text hover:underline cursor-pointer"
              >
                {SELF_HOSTED_TIER.eeNote} Contact us →
              </button>
            </div>

            <div className="space-y-3 lg:col-span-5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3.5 py-2.5">
                <code className="truncate font-mono text-xs text-foreground">
                  $ {SELF_HOSTED_TIER.command}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCommand()}
                  aria-label="Copy self-hosted Docker command"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {copiedCmd ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <a
                href={siteConfig.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: 'secondary', size: 'md' }), 'w-full')}
              >
                <Terminal className="h-4 w-4 text-primary-text" />
                Deploy Self-Hosted from GitHub
              </a>
            </div>
          </div>
        </div>
      </div>

      <div aria-live="polite" className="sr-only">
        {copiedCmd ? 'Self-hosted Docker command copied to clipboard.' : ''}
      </div>
    </section>
  )
}
