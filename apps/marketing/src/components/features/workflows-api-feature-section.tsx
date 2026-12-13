import { ArrowRight, ChartNoAxesColumn, Clock3, Tags } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { WORKFLOW_EXAMPLES } from '@/content/features'

export function WorkflowsApiFeatureSection() {
  return (
    <SectionShell
      id="workflows-api"
      withTopBorder
      title="Routine work moves to the right person."
      description="Use labels, assignment rules, response targets, and satisfaction reporting to keep support predictable as volume grows."
    >
      <div className="grid gap-8 lg:grid-cols-[1fr_0.85fr] lg:items-center">
        <div className="space-y-4">
          {WORKFLOW_EXAMPLES.map((flow) => (
            <article
              key={flow.title}
              className="rounded-[24px] border fine-rule bg-card p-5 interactive-lift"
            >
              <div className="flex items-start gap-4">
                <span className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary-text">
                  <Tags aria-hidden="true" className="size-4" />
                </span>
                <div>
                  <h3 className="text-xl font-semibold">{flow.title}</h3>
                  <div className="mt-3 grid gap-2 text-sm text-muted-foreground sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                    <span>{flow.trigger}</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="hidden size-4 text-primary-text sm:block"
                    />
                    <span className="font-medium text-foreground">{flow.action}</span>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>

        <div className="rounded-[30px] bg-ink p-6 text-[#fffdf8] shadow-[0_30px_70px_-40px_rgb(21_47_41/0.75)]">
          <div className="flex items-center gap-2">
            <ChartNoAxesColumn aria-hidden="true" className="size-5 text-primary" />
            <h3 className="text-xl font-semibold">Sample team report</h3>
          </div>
          <div className="mt-6 space-y-5">
            <div>
              <div className="flex justify-between text-sm">
                <span>Replies inside target</span>
                <span>86%</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-white/12">
                <div className="h-full w-[86%] rounded-full bg-primary" />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm">
                <span>Conversations resolved</span>
                <span>72%</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-white/12">
                <div className="h-full w-[72%] rounded-full bg-[#dcebe0]" />
              </div>
            </div>
            <div className="rounded-2xl bg-white/8 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Clock3 aria-hidden="true" className="size-4 text-primary" /> Response target
                example
              </p>
              <p className="mt-2 text-sm leading-relaxed text-[#d7e4dc]">
                Billing conversations are due for a first reply within four business hours. Teams
                can see what needs attention before the target passes.
              </p>
            </div>
            <p className="text-sm text-[#d7e4dc]">
              Satisfaction responses and workload trends help leaders understand quality, not just
              volume.
            </p>
          </div>
        </div>
      </div>
    </SectionShell>
  )
}
