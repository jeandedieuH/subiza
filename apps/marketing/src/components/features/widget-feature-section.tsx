import { WidgetPlayground } from '@/components/demos/widget-playground'
import { SectionShell } from '@/components/layout/section-shell'

export function WidgetFeatureSection() {
  return (
    <SectionShell
      id="widget"
      withTopBorder
      title="A chat widget shaped around your customer experience."
      description="Tune the greeting, color, shape, language direction, and quick replies. The same conversation continues in the shared inbox."
    >
      <WidgetPlayground />
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Lightweight by design</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            The web embed is intentionally small and isolated from your page styles.
          </p>
        </div>
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Recognizable customers</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Signed identity can connect a logged-in customer with earlier conversations.
          </p>
        </div>
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Web and mobile paths</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Use the web widget or the platform SDKs where your customers already are.
          </p>
        </div>
      </div>
    </SectionShell>
  )
}
