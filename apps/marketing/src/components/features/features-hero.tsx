import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { getPlatformUrl } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function FeaturesHero() {
  return (
    <section className="relative overflow-hidden border-b border-border pt-14 pb-16 sm:pt-20 sm:pb-20">
      <div
        aria-hidden="true"
        className="surface-grid pointer-events-none absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,#000_35%,transparent_100%)]"
      />
      <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />

      <div className="relative mx-auto max-w-7xl px-4 text-center sm:px-6 lg:px-8">
        <Badge tone="accent" className="mb-4">
          PLATFORM CAPABILITIES
        </Badge>
        <h1 className="mx-auto max-w-3xl text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-5xl sm:leading-[1.1]">
          Every layer engineered for speed, autonomy, and control.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Explore the complete Subiza architecture—from keyboard-first inbox triage and a{' '}
          <span className="font-mono text-foreground">&lt; 15 KB</span> Shadow DOM widget to
          zero-markup BYOK AI, Hybrid RAG, and YAML GitOps workflows.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <a
            href={getPlatformUrl('/signup')}
            className={cn(buttonVariants({ variant: 'primary', size: 'lg' }))}
          >
            Try Subiza Cloud Free
            <ArrowRight className="h-4 w-4" />
          </a>
          <Link to="/pricing" className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}>
            View Pricing
          </Link>
        </div>
      </div>
    </section>
  )
}
