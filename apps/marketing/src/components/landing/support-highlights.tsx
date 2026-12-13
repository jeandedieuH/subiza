import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { AiApprovalWorkflow } from '@/components/landing/ai-approval-workflow'
import { SUPPORT_SCENARIOS, type SupportScenario } from '@/content/landing'
import { cn } from '@/lib/utils'

function NotesFragment() {
  return (
    <div className="rounded-[24px] border fine-rule bg-card p-5 shadow-[0_24px_55px_-38px_rgb(21_47_41/0.55)]">
      <div className="flex items-center gap-3 border-b fine-rule pb-4">
        <img src="/images/nia.webp" alt="" className="size-10 rounded-full" />
        <div>
          <p className="text-sm font-semibold">Nia Okafor</p>
          <p className="text-xs text-muted-foreground">Team invitation question</p>
        </div>
      </div>
      <div className="mt-4 rounded-2xl bg-primary-subtle/75 p-4 text-sm leading-relaxed">
        <span className="font-semibold">Private note:</span> Nia is switching from a shared Gmail
        inbox. Assign to Priya and mention the import checklist before replying.
      </div>
      <div className="mt-4 flex items-center justify-between rounded-2xl border fine-rule p-3 text-sm">
        <span className="text-muted-foreground">Assigned to</span>
        <span className="font-semibold">Priya · onboarding</span>
      </div>
    </div>
  )
}

function HelpFragment() {
  return (
    <div className="rounded-[24px] border fine-rule bg-card p-5 shadow-[0_24px_55px_-38px_rgb(21_47_41/0.55)]">
      <div className="border-b fine-rule pb-4">
        <p className="text-sm font-semibold">Help article draft</p>
        <p className="mt-1 text-xs text-muted-foreground">Based on 18 similar conversations</p>
      </div>
      <div className="mt-4 space-y-3">
        <h3 className="text-lg font-semibold">Change a delivery address before shipping</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Written for customers who need to correct where an order is going.
        </p>
        <div className="rounded-2xl bg-leaf p-4 text-sm leading-relaxed dark:bg-leaf/35">
          “You can change a delivery address while the order is still pending. We’ll confirm the new
          address before the courier receives it.”
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Ready to publish</span>
        <span className="rounded-full bg-primary-subtle px-3 py-1.5 text-xs font-semibold text-primary-text">
          Draft
        </span>
      </div>
    </div>
  )
}

function ScenarioVisual({ scenario }: { scenario: SupportScenario['id'] }) {
  if (scenario === 'approval') return <AiApprovalWorkflow />
  if (scenario === 'help') return <HelpFragment />
  return <NotesFragment />
}

export function SupportHighlights() {
  const [selected, setSelected] = useState<SupportScenario>(() => {
    const scenario = SUPPORT_SCENARIOS[1]
    if (!scenario) throw new Error('Support scenarios are required')
    return scenario
  })

  return (
    <section className="py-16 sm:py-24">
      <div className="wrap grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
        <div>
          <h2 className="section-title">Everyday support, handled with care.</h2>
          <p className="lede mt-4">
            Choose a familiar moment and see how the work stays clear, accountable, and human.
          </p>

          <ul className="mt-8 border-t fine-rule" aria-label="Support scenarios">
            {SUPPORT_SCENARIOS.map((scenario) => {
              const active = scenario.id === selected.id
              return (
                <li key={scenario.id} className="border-b fine-rule">
                  <button
                    type="button"
                    onClick={() => setSelected(scenario)}
                    aria-expanded={active}
                    className="flex min-h-[64px] w-full items-center justify-between gap-4 py-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <span>
                      <span
                        className={cn(
                          'block text-lg font-semibold',
                          active ? 'text-foreground' : 'text-muted-foreground'
                        )}
                      >
                        {scenario.label}
                      </span>
                      {active ? (
                        <span className="mt-2 block max-w-xl text-sm leading-relaxed text-muted-foreground">
                          {scenario.description}
                        </span>
                      ) : null}
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className={cn(
                        'size-5 shrink-0 transition-transform',
                        active ? 'rotate-90 text-primary-text' : 'text-subtle-foreground'
                      )}
                    />
                  </button>
                  {active ? (
                    <Link
                      to={scenario.href}
                      hash={scenario.hash}
                      className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary-text underline decoration-primary/50 underline-offset-5"
                    >
                      {scenario.linkLabel}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex items-center">
          <div className="w-full rounded-[32px] bg-accent/70 p-4 sm:p-8 dark:bg-accent/35">
            <ScenarioVisual scenario={selected.id} />
          </div>
        </div>
      </div>
    </section>
  )
}
