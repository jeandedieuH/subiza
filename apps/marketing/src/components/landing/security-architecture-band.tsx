import { SectionShell } from '@/components/layout/section-shell'
import { SECURITY_ITEMS } from '@/content/landing'

export function SecurityArchitectureBand() {
  return (
    <SectionShell
      withTopBorder
      eyebrow="DEFENSE-IN-DEPTH SECURITY"
      title="Engineered around database-level tenant isolation and strict guardrails."
      description="Security is built into the PostgreSQL role model, outbound networking layer, and AI prompt boundary—never bolted on as an afterthought."
    >
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border md:grid-cols-2 lg:grid-cols-3">
        {SECURITY_ITEMS.map((item) => (
          <div key={item.title} className="bg-card p-6 sm:p-7">
            <p className="font-mono type-micro font-medium tracking-[0.1em] uppercase text-primary-text">
              {item.eyebrow}
            </p>
            <h3 className="mt-2.5 text-base font-semibold tracking-tight text-foreground">
              {item.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.description}</p>
          </div>
        ))}
      </div>
    </SectionShell>
  )
}
