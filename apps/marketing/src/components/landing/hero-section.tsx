import { ArrowRight, Check, Copy, Terminal } from 'lucide-react'
import { useState } from 'react'
import { InteractiveInboxHero } from '@/components/demos/interactive-inbox-hero'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { HERO_CONTENT } from '@/content/landing'
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function HeroSection() {
  const [copied, setCopied] = useState(false)

  async function handleCopyDocker() {
    try {
      await navigator.clipboard.writeText(HERO_CONTENT.dockerCommand)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <section className="relative overflow-hidden pt-14 pb-20 sm:pt-20 sm:pb-24">
      <div
        aria-hidden="true"
        className="surface-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(ellipse_80%_60%_at_50%_15%,#000_35%,transparent_100%)]"
      />
      <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl text-center">
          <Badge tone="accent" className="mb-5">
            {HERO_CONTENT.eyebrow}
          </Badge>

          <h1 className="text-[2.25rem] font-semibold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-5xl lg:text-[3.75rem]">
            Customer support engineered for{' '}
            <span className="text-primary-text">speed, AI transparency,</span> and zero lock-in.
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            {HERO_CONTENT.subheadline}
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={getPlatformUrl('/signup')}
              className={cn(buttonVariants({ variant: 'primary', size: 'lg' }))}
            >
              {HERO_CONTENT.primaryCta}
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#developer-spotlight"
              className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}
            >
              <Terminal className="h-4 w-4 text-primary-text" />
              {HERO_CONTENT.secondaryCta}
            </a>
          </div>

          {/* Copyable Self-Host Terminal Pill */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-card/90 px-3 py-1.5 shadow-sm">
              <span className="font-mono text-xs text-primary-text select-none">$</span>
              <code className="truncate font-mono text-xs text-foreground">
                {HERO_CONTENT.dockerCommand}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyDocker()}
                aria-label="Copy docker compose command"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-muted text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              >
                {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
            <a
              href={siteConfig.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground"
            >
              View on GitHub →
            </a>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono type-caption text-subtle-foreground">
            {HERO_CONTENT.trustItems.map((item, idx) => (
              <span key={item} className="inline-flex items-center gap-2">
                {idx > 0 ? <span aria-hidden="true">·</span> : null}
                <span>{item}</span>
              </span>
            ))}
          </div>
        </div>

        <InteractiveInboxHero />
      </div>

      <div aria-live="polite" className="sr-only">
        {copied ? 'Docker Compose command copied to clipboard.' : ''}
      </div>
    </section>
  )
}
