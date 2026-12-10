import { METRICS_STRIP_ITEMS } from '@/content/landing'

export function MetricsStrip() {
  return (
    <section
      aria-label="Engineering budgets and targets"
      className="border-y border-border bg-card/45"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4">
          {METRICS_STRIP_ITEMS.map((item) => (
            <div key={item.label} className="py-8 sm:px-6 first:sm:pl-0 last:sm:pr-0">
              <p className="tabular-nums text-3xl font-semibold tracking-[-0.03em] text-primary-text sm:text-4xl">
                {item.value}
              </p>
              <p className="mt-2 text-sm font-medium text-foreground">{item.label}</p>
              <p className="mt-1 font-mono type-caption text-muted-foreground">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
