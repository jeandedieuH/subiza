import { WidgetPlayground } from '@/components/demos/widget-playground'
import { SectionShell } from '@/components/layout/section-shell'

const WIDGET_SPECS = [
  {
    title: 'Constructable Stylesheets (CSP Safe)',
    description:
      'Mounts inside an isolated Shadow DOM host using adoptedStyleSheets—zero unsafe-inline style tags and zero CSS bleed from host sites.'
  },
  {
    title: 'Transactional HMAC Identity Merge',
    description:
      'Verify userHash = HMAC_SHA256(secret, userId) server-side to merge anonymous visitor history cleanly without duplicate contacts.'
  },
  {
    title: '@subiza/react & Expo Mobile SDK',
    description:
      'Wrap Next.js/Vite apps with <SubizaProvider> or ship native iOS/Android support sheets and Expo Push hooks via @subiza/react-native.'
  }
] as const

export function WidgetFeatureSection() {
  return (
    <SectionShell
      id="widget"
      withTopBorder
      eyebrow="02 · CUSTOMER EMBEDS & SDKS"
      title="A sub-16 KB web widget that never slows down your product."
      description="Two-stage lazy zero-dependency architecture: loader.js (< 3.5 KB gzip) mounts instantly while chat.js (< 12.5 KB gzip) loads on demand."
    >
      <WidgetPlayground />

      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
        {WIDGET_SPECS.map((spec) => (
          <div key={spec.title} className="rounded-xl border border-border bg-card p-5">
            <h3 className="text-base font-semibold tracking-tight text-foreground">{spec.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{spec.description}</p>
          </div>
        ))}
      </div>
    </SectionShell>
  )
}
