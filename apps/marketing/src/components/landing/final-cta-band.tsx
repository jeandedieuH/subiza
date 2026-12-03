import { ArrowRight, MessageSquareText, Terminal } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { FINAL_CTA_CONTENT } from '@/content/landing'
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'
import { useModalStore } from '@/stores/modal-store'

export function FinalCtaBand() {
  const openContactModal = useModalStore((state) => state.openContactModal)

  return (
    <section className="border-t border-border py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card px-6 py-14 text-center shadow-lg sm:px-12 sm:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/70 to-transparent"
          />
          <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />

          <div className="relative mx-auto max-w-2xl">
            <h2 className="text-3xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl">
              {FINAL_CTA_CONTENT.headline}
            </h2>
            <p className="mt-3.5 text-base leading-relaxed text-muted-foreground sm:text-lg">
              {FINAL_CTA_CONTENT.subtitle}
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <a
                href={getPlatformUrl('/signup')}
                className={cn(buttonVariants({ variant: 'primary', size: 'lg' }))}
              >
                Start Free on Cloud
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href={siteConfig.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}
              >
                <Terminal className="h-4 w-4 text-primary-text" />
                Self-Host via Docker
              </a>
              <Button
                variant="ghost"
                size="lg"
                onClick={() =>
                  openContactModal({
                    interest: 'Subiza Cloud Enterprise',
                    source: 'landing-final-cta'
                  })
                }
              >
                <MessageSquareText className="h-4 w-4" />
                Talk to Sales
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
