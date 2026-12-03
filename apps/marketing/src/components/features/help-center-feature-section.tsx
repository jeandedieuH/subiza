import { BookOpen, Database, Globe, Sparkles } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { HELP_CENTER_SOURCES, LLMS_TXT_PREVIEW } from '@/content/features'

export function HelpCenterFeatureSection() {
  return (
    <SectionShell
      id="help-center"
      withTopBorder
      eyebrow="05 · SSR HELP CENTER & KNOWLEDGE BASE"
      title="Docs built for humans under 15 ms—and AI agents via /llms.txt."
      description="Serve Bun-native React SSR Help Centers on custom domains with Shiki LRU caching, public SEO sitemaps, private JWT portals, and raw Markdown endpoints."
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-6">
          <div className="rounded-2xl border border-border bg-card p-6">
            <div className="flex items-center gap-2 font-mono type-caption text-primary-text">
              <Database className="h-4 w-4" />
              MULTI-SOURCE INGESTION PIPELINE
            </div>
            <h3 className="mt-2.5 text-lg font-semibold tracking-tight text-foreground">
              One knowledge pipeline feeds both SSR docs and Hybrid RAG
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Markdown-aware chunking runs via pg-boss and invalidates cached HTML immediately over
              Postgres LISTEN/NOTIFY whenever an article publishes.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {HELP_CENTER_SOURCES.map((source) => (
                <div
                  key={source}
                  className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs font-medium text-foreground"
                >
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                  <span>{source}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-4">
              <Globe className="h-4 w-4 text-primary-text" />
              <p className="mt-2 text-sm font-semibold text-foreground">
                Custom Domains + Auto TLS
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Host-header routing resolves help.acme.com via bundled Caddy on-demand TLS or Cloud
                CDN.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <Sparkles className="h-4 w-4 text-primary-text" />
              <p className="mt-2 text-sm font-semibold text-foreground">
                Public &amp; Private Portals
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Full RTL i18n, sitemap.xml &amp; OG metadata for public docs, plus JWT-gated B2B
                portals.
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg lg:col-span-6">
          <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5">
            <span className="font-mono type-caption text-foreground">
              GET https://help.acme.dev/llms.txt
            </span>
            <Badge tone="success">12 ms TTFB · ETag Cached</Badge>
          </div>
          <pre className="overflow-x-auto bg-[#0B0C0E] p-5 font-mono text-xs leading-relaxed text-[#E4E4E7]">
            <code>{LLMS_TXT_PREVIEW}</code>
          </pre>
          <div className="border-t border-border bg-muted/30 px-4 py-2.5 font-mono type-micro text-muted-foreground">
            Also serves clean raw Markdown at{' '}
            <code className="text-foreground">/articles/:slug.md</code> for Cursor, Claude, and
            agentic crawlers.
          </div>
        </div>
      </div>
    </SectionShell>
  )
}
