import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function SecuritySelfHostSection() {
  return (
    <SectionShell
      id="self-host"
      withTopBorder
      className="bg-accent/55 dark:bg-accent/25"
      title="Prefer to run it yourself?"
      description="The Apache-2.0 core can live on your own servers with unlimited agents and conversations. You keep responsibility for hosting, backups, updates, and AI provider costs."
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
        <div className="rounded-[28px] border fine-rule bg-card p-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-2xl bg-ink px-4 py-3 font-semibold text-white">
              Subiza application
            </span>
            <span aria-hidden="true" className="h-px w-10 bg-border" />
            <span className="rounded-2xl border fine-rule px-4 py-3 font-semibold">PostgreSQL</span>
          </div>
          <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground">
            A deliberately small deployment shape makes the system understandable. Enterprise access
            features can be discussed separately for Cloud or self-hosted teams.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 lg:flex-col">
          <Link to="/self-hosted" className={cn(buttonVariants({ size: 'lg' }))}>
            Explore self-hosting
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link
            to="/enterprise"
            className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}
          >
            Enterprise access
          </Link>
        </div>
      </div>
    </SectionShell>
  )
}
