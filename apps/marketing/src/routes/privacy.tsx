import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { PRIVACY_META, PRIVACY_SECTIONS } from '@/content/legal'
import { buildPageHead } from '@/lib/seo'

export const Route = createFileRoute('/privacy')({
  head: () =>
    buildPageHead({
      title: 'Privacy Policy — Subiza',
      description: PRIVACY_META.subtitle,
      path: '/privacy'
    }),
  component: PrivacyPage
})

function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-20">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 font-mono type-caption text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Subiza
      </Link>

      <header className="mt-6 border-b border-border pb-8">
        <Badge tone="accent" className="mb-3">
          Last updated · {PRIVACY_META.lastUpdated}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
          {PRIVACY_META.title}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          {PRIVACY_META.subtitle}
        </p>

        <nav
          aria-label="Table of contents"
          className="mt-6 rounded-xl border border-border bg-card p-4"
        >
          <p className="font-mono type-micro uppercase tracking-wider text-subtle-foreground">
            Contents
          </p>
          <ul className="mt-2.5 space-y-1.5 text-sm">
            {PRIVACY_SECTIONS.map((sec) => (
              <li key={sec.id}>
                <a
                  href={`#${sec.id}`}
                  className="text-muted-foreground transition-colors hover:text-primary-text"
                >
                  {sec.heading}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <div className="mt-10 space-y-10">
        {PRIVACY_SECTIONS.map((sec) => (
          <section key={sec.id} id={sec.id} className="scroll-mt-24 space-y-3">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">{sec.heading}</h2>
            {sec.paragraphs.map((paragraph) => (
              <p
                key={paragraph}
                className="text-sm leading-relaxed text-muted-foreground sm:text-base"
              >
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>
    </article>
  )
}
