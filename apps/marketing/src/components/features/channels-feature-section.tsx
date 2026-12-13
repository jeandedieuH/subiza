import { Check } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { CHANNEL_CARDS } from '@/content/features'

const channelImages: Record<string, string | undefined> = {
  Gmail: '/images/integrations/gmail.svg',
  WhatsApp: '/images/integrations/whatsapp.svg',
  Slack: '/images/integrations/slack.svg',
  Discord: '/images/integrations/discord.svg'
}

export function ChannelsFeatureSection() {
  return (
    <SectionShell
      id="channels"
      withTopBorder
      title="One customer history, whichever door they use."
      description="Chat, email, community channels, and WhatsApp can all become conversations owned by the same team."
    >
      <div className="border-t fine-rule">
        {CHANNEL_CARDS.map((channel) => (
          <article
            key={channel.name}
            className="grid gap-4 border-b fine-rule py-6 lg:grid-cols-[260px_1fr_280px] lg:items-center"
          >
            <div className="flex items-center gap-3">
              {channel.name === 'Live chat' ? (
                <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  S
                </span>
              ) : channel.name === 'Email' ? (
                <img src={channelImages.Gmail} alt="" className="size-8" loading="lazy" />
              ) : channel.name === 'WhatsApp' ? (
                <img src={channelImages.WhatsApp} alt="" className="size-8" loading="lazy" />
              ) : channel.name === 'Slack and Discord' ? (
                <span className="flex gap-1.5">
                  <img src={channelImages.Slack} alt="" className="size-8" loading="lazy" />
                  <img src={channelImages.Discord} alt="" className="size-8" loading="lazy" />
                </span>
              ) : null}
              <div>
                <h3 className="text-xl font-semibold">{channel.name}</h3>
                <Badge tone="accent" className="mt-1">
                  {channel.badge}
                </Badge>
              </div>
            </div>
            <p className="leading-relaxed text-muted-foreground">{channel.description}</p>
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {channel.specs.map((spec) => (
                <li key={spec} className="flex items-center gap-2">
                  <Check aria-hidden="true" className="size-4 text-primary-text" />
                  {spec}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </SectionShell>
  )
}
