import { Link } from '@tanstack/react-router'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { DeveloperCodeTabs } from '@/components/demos/developer-code-tabs'
import { SectionShell } from '@/components/layout/section-shell'
import { buttonVariants } from '@/components/ui/button'
import { DEVELOPER_SPOTLIGHT_CONTENT } from '@/content/landing'
import { siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function DeveloperSpotlight() {
  return (
    <SectionShell id="developer-spotlight" withTopBorder>
      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <p className="mb-3 font-mono text-xs font-medium tracking-[0.12em] uppercase text-primary-text">
            {DEVELOPER_SPOTLIGHT_CONTENT.eyebrow}
          </p>
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl sm:leading-[1.14]">
            {DEVELOPER_SPOTLIGHT_CONTENT.title}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            {DEVELOPER_SPOTLIGHT_CONTENT.description}
          </p>

          <ul className="mt-6 space-y-3">
            {DEVELOPER_SPOTLIGHT_CONTENT.bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-2.5 text-sm text-foreground/90">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary-text" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              to="/features"
              hash="workflows-api"
              className={cn(buttonVariants({ variant: 'secondary', size: 'md' }))}
            >
              Explore Workflows &amp; API
              <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href={siteConfig.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: 'ghost', size: 'md' }))}
            >
              Read Docs →
            </a>
          </div>
        </div>

        <div className="lg:col-span-7">
          <DeveloperCodeTabs />
        </div>
      </div>
    </SectionShell>
  )
}
