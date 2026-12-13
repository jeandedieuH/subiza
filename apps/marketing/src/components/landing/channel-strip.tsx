import { MessagesSquare } from 'lucide-react'
import { CHANNEL_ITEMS } from '@/content/landing'

export function ChannelStrip() {
  return (
    <section aria-label="Supported customer channels" className="wrap border-y fine-rule py-5">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4 lg:justify-between">
        <p className="text-[15px] font-medium text-muted-foreground">
          Meet customers where they are
        </p>
        {CHANNEL_ITEMS.map((item) => (
          <span
            key={item.name}
            className="inline-flex min-h-8 items-center gap-2.5 text-[15px] font-semibold text-foreground"
          >
            {item.type === 'lucide' ? (
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <MessagesSquare aria-hidden="true" className="size-4" />
              </span>
            ) : (
              <img src={item.src} alt="" className="size-6 object-contain" loading="lazy" />
            )}
            {item.name}
          </span>
        ))}
      </div>
    </section>
  )
}
