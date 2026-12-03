import { CheckCircle2 } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { CLOUD_VS_SELFHOST_CARDS } from '@/content/pricing'

export function CloudVsSelfHostStrip() {
  return (
    <SectionShell
      withTopBorder
      eyebrow="DEPLOYMENT DECISION"
      title="Cloud convenience or self-hosted sovereignty—never locked in."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {CLOUD_VS_SELFHOST_CARDS.map((card, index) => (
          <div
            key={card.title}
            className={
              index === 0
                ? 'rounded-2xl border border-primary/35 bg-card p-6 sm:p-8'
                : 'rounded-2xl border border-border bg-card p-6 sm:p-8'
            }
          >
            <p className="font-mono type-micro font-medium tracking-[0.1em] uppercase text-primary-text">
              {card.eyebrow}
            </p>
            <h3 className="mt-2.5 text-xl font-semibold tracking-tight text-foreground">
              {card.title}
            </h3>
            <ul className="mt-5 space-y-3">
              {card.points.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SectionShell>
  )
}
