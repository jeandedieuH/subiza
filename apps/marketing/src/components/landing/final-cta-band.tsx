import { ArrowRight } from 'lucide-react'
import { CloudLink } from '@/components/layout/cloud-link'
import { Button } from '@/components/ui/button'
import { FINAL_CTA_CONTENT } from '@/content/landing'
import { useModalStore } from '@/stores/modal-store'

export function FinalCtaBand() {
  const openContactModal = useModalStore((state) => state.openContactModal)

  return (
    <section className="border-t fine-rule py-16 sm:py-24">
      <div className="wrap">
        <div className="relative overflow-hidden rounded-[36px] bg-ink px-6 py-14 text-[#fffdf8] sm:px-12 sm:py-16">
          <svg
            aria-hidden="true"
            viewBox="0 0 240 20"
            className="absolute -top-2 right-10 h-16 w-64 rotate-3 fill-primary/70"
          >
            <path d="M1 14Q89 -5 238 7Q244 10 232 12Q111 7 6 20Z" />
          </svg>
          <div className="relative grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="max-w-2xl">
              <h2 className="section-title">{FINAL_CTA_CONTENT.headline}</h2>
              <p className="mt-4 text-lg leading-relaxed text-[#d7e4dc]">
                {FINAL_CTA_CONTENT.subtitle}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 lg:flex-col lg:items-stretch">
              <CloudLink />
              <Button
                variant="secondary"
                size="lg"
                onClick={() =>
                  openContactModal({
                    interest: 'Subiza Cloud Enterprise',
                    source: 'landing-final-cta'
                  })
                }
                className="border-white/20 bg-white/10 text-white hover:bg-white/16"
              >
                Talk to sales
                <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
