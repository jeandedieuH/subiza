import { InteractiveInboxHero } from '@/components/demos/interactive-inbox-hero'

export function InboxTour() {
  return (
    <section
      id="inbox-demo"
      className="scroll-mt-10 overflow-hidden bg-leaf/55 py-16 sm:py-24 dark:bg-leaf/25"
    >
      <div className="wrap">
        <div className="max-w-2xl">
          <h2 className="section-title">See what your team sees.</h2>
          <p className="lede mt-4">
            Try a sample conversation. You can review a refund, reply, or hand it to a teammate.
          </p>
        </div>
        <InteractiveInboxHero />
      </div>
    </section>
  )
}
