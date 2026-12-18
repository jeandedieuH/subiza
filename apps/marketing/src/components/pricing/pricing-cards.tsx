import { CLOUD_PLAN_CATALOG } from '@subiza/shared'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, Copy, Minus, Terminal } from 'lucide-react'
import { useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { CLOUD_TIERS, COMPARISON_GROUPS, SELF_HOSTED_TIER } from '@/content/pricing'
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
      // Clipboard can be unavailable in restrictive browser contexts.
    }
  }

  return (
    <section className="pt-6 pb-16">
      <div className="wrap">
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {CLOUD_TIERS.map((tier) => {
            const plan = CLOUD_PLAN_CATALOG[tier.id]
            const price = billingCycle === 'annual' ? plan.annualUsd / 12 : plan.monthlyUsd
            const amount =
              tier.id === 'enterprise'
                ? null
                : price === 0
                  ? '$0'
                  : billingCycle === 'annual'
                    ? `$${price.toFixed(2)}`
                    : `$${price}`
            const isGrowth = tier.id === 'growth'
            const ctaLabel = siteConfig.signupEnabled ? tier.ctaLabel : 'Sign in to Subiza'

            return (
              <article
                key={tier.id}
                data-testid={`pricing-card-${tier.id}`}
                className={cn(
                  'flex min-h-full flex-col rounded-[28px] border fine-rule bg-card p-6',
                  isGrowth &&
                    'border-primary/70 bg-leaf/45 shadow-[0_24px_55px_-42px_rgb(21_47_41/0.7)] dark:bg-leaf/20'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-2xl font-semibold">{tier.name}</h2>
                    <p className="mt-2 min-h-14 text-sm leading-relaxed text-muted-foreground">
                      {tier.tagline}
                    </p>
                  </div>
                  {isGrowth ? (
                    <span className="shrink-0 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                      Most popular
                    </span>
                  ) : null}
                </div>

                <div className="mt-4 border-y fine-rule py-5">
                  {amount ? (
                    <div className="flex items-end gap-2">
                      <span
                        data-testid={`price-value-${tier.id}`}
                        className="text-4xl font-semibold tracking-tight tabular-nums"
                      >
                        {amount}
                      </span>
                      <span className="pb-1 text-sm text-muted-foreground">/ month</span>
                    </div>
                  ) : (
                    <span
                      data-testid={`price-value-${tier.id}`}
                      className="text-4xl font-semibold tracking-tight"
                    >
                      Custom
                    </span>
                  )}
                  <p className="mt-2 text-sm text-muted-foreground">
                    {tier.id === 'enterprise'
                      ? 'Discuss the right deployment and access needs'
                      : price === 0
                        ? 'No card required'
                        : billingCycle === 'annual'
                          ? `Billed $${plan.annualUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} once per year · saves 20%`
                          : 'Flat workspace price, billed monthly'}
                  </p>
                </div>

                <div className="mt-5">
                  {tier.ctaPlanQuery ? (
                    <a
                      href={getPlatformUrl(`/signup?plan=${tier.ctaPlanQuery}`)}
                      className={cn(
                        buttonVariants({ variant: isGrowth ? 'primary' : 'secondary' }),
                        'w-full whitespace-normal text-center'
                      )}
                    >
                      {ctaLabel}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        openContactModal({ interest: tier.contactInterest, source: 'pricing-page' })
                      }
                      className={cn(
                        buttonVariants({ variant: 'secondary' }),
                        'w-full cursor-pointer'
                      )}
                    >
                      {tier.ctaLabel}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </div>

                <div className="mt-6 flex flex-1 flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t fine-rule pt-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-subtle-foreground">
                      All features
                    </span>
                    <span className="inline-flex items-center gap-2.5 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Check aria-hidden="true" className="size-3 text-primary-text" />
                        Included
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Minus aria-hidden="true" className="size-3 text-muted-foreground/40" />
                        Not included
                      </span>
                    </span>
                  </div>

                  <div className="mt-4 space-y-4">
                    {COMPARISON_GROUPS.map((group) => (
                      <div key={group.title}>
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground/80">
                          {group.title}
                        </p>
                        <ul className="space-y-1">
                          {group.rows.map((row) => {
                            const value = row[tier.id]
                            const included = value !== false
                            return (
                              <li
                                key={row.feature}
                                className="flex items-start gap-2 text-xs leading-5"
                              >
                                {included ? (
                                  <Check
                                    aria-hidden="true"
                                    className="mt-0.5 size-3.5 shrink-0 text-primary-text"
                                  />
                                ) : (
                                  <Minus
                                    aria-hidden="true"
                                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/35"
                                  />
                                )}
                                <span
                                  className={cn(
                                    'flex-1',
                                    included
                                      ? 'font-medium text-foreground'
                                      : 'text-muted-foreground/45'
                                  )}
                                >
                                  {row.feature}
                                </span>
                                {typeof value === 'string' ? (
                                  <span
                                    className={cn(
                                      'ml-2 shrink-0 font-mono text-[11px] tabular-nums',
                                      included
                                        ? 'font-semibold text-foreground'
                                        : 'text-muted-foreground/45'
                                    )}
                                  >
                                    {value}
                                  </span>
                                ) : null}
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <div className="mt-10 grid gap-6 rounded-[30px] border fine-rule bg-accent/60 p-6 dark:bg-accent/25 lg:grid-cols-[1fr_0.75fr] lg:items-center">
          <div>
            <p className="text-sm font-semibold text-primary-text">{SELF_HOSTED_TIER.badge}</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight">{SELF_HOSTED_TIER.title}</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              {SELF_HOSTED_TIER.description}
            </p>
            <button
              type="button"
              onClick={() =>
                openContactModal({
                  interest: 'Self-Hosted /ee License',
                  source: 'pricing-selfhost-note'
                })
              }
              className="mt-3 cursor-pointer font-semibold text-primary-text underline underline-offset-4"
            >
              {SELF_HOSTED_TIER.eeNote}
            </button>
          </div>
          <div className="min-w-0">
            <Link
              to="/self-hosted"
              className="inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4"
            >
              Explore self-hosting
            </Link>
            <details className="mt-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-foreground">
                Docker command
              </summary>
              <div className="mt-2">
                <div className="rounded-2xl bg-ink p-4 text-white">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <Terminal aria-hidden="true" className="size-4 text-primary" /> Docker Compose
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCommand()}
                      className="min-h-9 cursor-pointer rounded-full bg-white/10 px-3 text-xs font-semibold hover:bg-white/15"
                    >
                      {copiedCmd ? (
                        'Copied'
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Copy aria-hidden="true" className="size-3.5" /> Copy
                        </span>
                      )}
                    </button>
                  </div>
                  <code className="block overflow-x-auto text-sm leading-relaxed text-[#d7e4dc]">
                    {SELF_HOSTED_TIER.command}
                  </code>
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>
    </section>
  )
}
