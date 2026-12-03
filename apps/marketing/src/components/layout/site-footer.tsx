import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Scale } from 'lucide-react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'
import { FOOTER_COLUMNS } from '@/content/navigation'
import { siteConfig } from '@/lib/site-config'
import { useModalStore } from '@/stores/modal-store'

export function SiteFooter() {
  const openContactModal = useModalStore((state) => state.openContactModal)

  return (
    <footer className="border-t border-border bg-card/40">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link
              to="/"
              aria-label="Subiza Home"
              className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandLogo className="h-6 w-auto" />
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Subiza <span className="italic">(Kinyarwanda: &ldquo;answer&rdquo;)</span> is an
              ultra-lightweight, AI-native, and self-hostable customer support platform engineered
              for modern product and support teams.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Badge tone="accent">
                <Scale className="h-3 w-3" />
                Apache-2.0 Open Core
              </Badge>
              <span className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono type-caption text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                Cloud operational
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.heading}>
                <h2 className="font-mono text-xs font-medium tracking-[0.08em] uppercase text-foreground">
                  {column.heading}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((item) => {
                    if (item.action === 'contact') {
                      return (
                        <li key={item.label}>
                          <button
                            type="button"
                            onClick={() => openContactModal({ source: 'footer' })}
                            className="text-left text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                          >
                            {item.label}
                          </button>
                        </li>
                      )
                    }

                    if (item.to) {
                      return (
                        <li key={item.label}>
                          <Link
                            to={item.to}
                            {...(item.hash ? { hash: item.hash } : {})}
                            className="text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {item.label}
                          </Link>
                        </li>
                      )
                    }

                    return (
                      <li key={item.label}>
                        <a
                          href={item.href}
                          target={item.external ? '_blank' : undefined}
                          rel={item.external ? 'noopener noreferrer' : undefined}
                          className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span>{item.label}</span>
                          {item.external ? (
                            <ArrowUpRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                          ) : null}
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border/80 pt-8 text-xs text-subtle-foreground sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} Subiza. Apache-2.0 Open Core &amp; Subiza Cloud.</p>
          <div className="flex flex-wrap items-center gap-4 font-mono">
            <span>Bun · ElysiaJS · PostgreSQL 17 + pgvector</span>
            <a
              href={siteConfig.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              GitHub
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
