import { CheckCircle2 } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { CLOUD_VS_SELFHOST_CARDS } from '@/content/pricing'

export function CloudVsSelfHostStrip() {
  return (
    <SectionShell
      withTopBorder
      title="Choose the operating model your team can sustain."
      description="Cloud removes maintenance work. Self-hosting provides infrastructure control, with real operational responsibility."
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
            <p className="text-sm font-semibold text-primary-text">{card.eyebrow}</p>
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
