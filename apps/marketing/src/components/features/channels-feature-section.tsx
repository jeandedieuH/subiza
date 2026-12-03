import { Check } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { CHANNEL_CARDS } from '@/content/features'

export function ChannelsFeatureSection() {
  return (
    <SectionShell
      id="channels"
      withTopBorder
      eyebrow="04 · OMNICHANNEL & ENGINEERING CONNECTORS"
      title="Every customer channel unified into one append-only timeline."
      description="Switch seamlessly between widget, email, Slack Connect, Discord, WhatsApp, and two-way GitHub or Linear issues without fragmenting customer history."
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {CHANNEL_CARDS.map((channel) => (
          <article
            key={channel.name}
            className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  {channel.name}
                </h3>
                <Badge tone="accent">{channel.badge}</Badge>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {channel.description}
              </p>
            </div>

            <ul className="mt-5 space-y-1.5 border-t border-border/70 pt-4">
              {channel.specs.map((spec) => (
                <li
                  key={spec}
                  className="flex items-center gap-2 font-mono type-caption text-muted-foreground"
                >
                  <Check className="h-3.5 w-3.5 text-primary-text" />
                  <span>{spec}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </SectionShell>
  )
}
