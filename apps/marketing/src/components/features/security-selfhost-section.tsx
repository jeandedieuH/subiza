import { Link } from '@tanstack/react-router'
import { ArrowRight, CheckCircle2, Server } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { DEPLOYMENT_TOPOLOGIES } from '@/content/features'
import { siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function SecuritySelfHostSection() {
  const topologies = [DEPLOYMENT_TOPOLOGIES.singleNode, DEPLOYMENT_TOPOLOGIES.scaleOut]

  return (
    <SectionShell
      id="self-host"
      withTopBorder
      withGrid
      eyebrow="07 · DEPLOYMENT & SCALE-OUT"
      title="Start on a $5 VPS. Scale to multi-region Cloud with env vars."
      description="Identical codebase from 2 containers under 350 MB RAM up to horizontally scaled API, WebSocket, and worker pools."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {topologies.map((topo, idx) => (
          <div
            key={topo.title}
            className={cn(
              'rounded-2xl border bg-card p-6 shadow-md sm:p-8',
              idx === 0 ? 'border-primary/35' : 'border-border'
            )}
          >
            <Badge tone={idx === 0 ? 'accent' : 'neutral'}>{topo.badge}</Badge>
            <h3 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
              {topo.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{topo.subtitle}</p>

            <div className="mt-5 space-y-2.5">
              {topo.nodes.map((node) => (
                <div
                  key={node}
                  className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/40 p-3 font-mono text-xs text-foreground"
                >
                  <Server className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-text" />
                  <span>{node}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center gap-2 font-mono type-caption text-success">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{topo.benchmark}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <Link to="/pricing" className={cn(buttonVariants({ variant: 'primary', size: 'lg' }))}>
          Compare Cloud &amp; Self-Hosted Plans
          <ArrowRight className="h-4 w-4" />
        </Link>
        <a
          href={siteConfig.githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }))}
        >
          Inspect Source on GitHub
        </a>
      </div>
    </SectionShell>
  )
}
