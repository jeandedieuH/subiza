import { SectionShell } from '@/components/layout/section-shell'
import { WORKFLOWS_API_CARDS } from '@/content/features'

export function WorkflowsApiFeatureSection() {
  return (
    <SectionShell
      id="workflows-api"
      withTopBorder
      eyebrow="06 · AUTOMATION, ANALYTICS & DEVELOPER PLATFORM"
      title="Deterministic workflows, Live Cards, and < 30 ms Postgres rollups."
      description="No visual spaghetti graphs—version-control structured YAML pipelines in Git, ship Standard Webhooks with DLQ replay, and track SLA & CSAT natively."
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {WORKFLOWS_API_CARDS.map((card) => (
          <article
            key={card.title}
            className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6"
          >
            <div>
              <p className="font-mono type-micro font-medium tracking-[0.1em] uppercase text-primary-text">
                {card.eyebrow}
              </p>
              <h3 className="mt-2.5 text-lg font-semibold tracking-tight text-foreground">
                {card.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {card.description}
              </p>
            </div>
            <div className="mt-5 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono type-caption text-foreground">
              {card.codeHint}
            </div>
          </article>
        ))}
      </div>
    </SectionShell>
  )
}
