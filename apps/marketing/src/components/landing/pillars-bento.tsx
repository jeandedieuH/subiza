import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Bot, Inbox, Layers, ShieldCheck, Smartphone } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { buttonVariants } from '@/components/ui/button'
import { type BentoPillar, PILLARS_BENTO_ITEMS } from '@/content/landing'
import { cn } from '@/lib/utils'

function PillarIcon({ id }: { id: BentoPillar['id'] }) {
  switch (id) {
    case 'inbox':
      return <Inbox className="h-4 w-4 text-primary-text" />
    case 'mcp':
      return <ShieldCheck className="h-4 w-4 text-primary-text" />
    case 'byok':
      return <Bot className="h-4 w-4 text-primary-text" />
    case 'widget':
      return <Smartphone className="h-4 w-4 text-primary-text" />
    case 'channels':
      return <Layers className="h-4 w-4 text-primary-text" />
    case 'help-center':
      return <BookOpen className="h-4 w-4 text-primary-text" />
  }
}

function PillarSchematic({ id }: { id: BentoPillar['id'] }) {
  if (id === 'widget') {
    return (
      <div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 space-y-2">
        <div className="flex items-center justify-between font-mono type-micro">
          <span className="text-foreground">Subiza Shadow DOM</span>
          <span className="text-primary-text font-semibold">14.0 KB gzip</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-background">
          <div className="h-full w-[7%] rounded-full bg-primary" />
        </div>
        <div className="flex items-center justify-between font-mono type-micro text-subtle-foreground">
          <span>Typical Legacy Widget</span>
          <span>385+ KB</span>
        </div>
      </div>
    )
  }

  if (id === 'mcp') {
    return (
      <div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 font-mono type-caption space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-foreground">orders.lookup</span>
          <span className="rounded bg-success-subtle px-1.5 py-0.5 text-[10px] text-success">
            auto_allow
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-foreground">stripe.refund</span>
          <span className="rounded bg-warning-subtle px-1.5 py-0.5 text-[10px] text-warning">
            require_approval
          </span>
        </div>
      </div>
    )
  }

  if (id === 'help-center') {
    return (
      <div className="mt-5 rounded-xl border border-border bg-muted/40 p-3 font-mono type-caption text-muted-foreground">
        <div className="flex items-center justify-between text-foreground">
          <span>GET /llms.txt</span>
          <span className="text-success">12 ms · ETag</span>
        </div>
        <p className="mt-1 truncate text-[11px] text-subtle-foreground">
          /articles/custom-domains.md · Shiki LRU cached
        </p>
      </div>
    )
  }

  return null
}

export function PillarsBento() {
  return (
    <SectionShell
      eyebrow="CORE PLATFORM"
      title="Six engineering pillars. One cohesive timeline."
      description="Built from the ground up with Bun, ElysiaJS, React 19, and PostgreSQL 17—so every surface stays fast, composable, and transparent."
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {PILLARS_BENTO_ITEMS.map((pillar) => (
          <article
            key={pillar.id}
            className={cn(
              'group flex flex-col justify-between rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/40',
              pillar.spanClass
            )}
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono type-caption tracking-[0.08em] uppercase text-primary-text">
                  {pillar.eyebrow}
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/60">
                  <PillarIcon id={pillar.id} />
                </div>
              </div>

              <h3 className="mt-4 text-xl font-semibold tracking-[-0.02em] text-foreground">
                {pillar.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                {pillar.description}
              </p>

              <PillarSchematic id={pillar.id} />
            </div>

            <div className="mt-5 flex flex-wrap gap-1.5 border-t border-border/70 pt-4">
              {pillar.highlights.map((chip) => (
                <span
                  key={chip}
                  className="rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono type-micro text-muted-foreground"
                >
                  {chip}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>

      <div className="mt-10 flex justify-center">
        <Link to="/features" className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}>
          Explore all platform capabilities
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </SectionShell>
  )
}
