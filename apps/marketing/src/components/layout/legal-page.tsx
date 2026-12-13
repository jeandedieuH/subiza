import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { LegalSection } from '@/content/legal'

interface LegalMeta {
  readonly lastUpdated: string
  readonly title: string
  readonly subtitle: string
}

interface LegalPageProps {
  meta: LegalMeta
  sections: ReadonlyArray<LegalSection>
}

export function LegalPage({ meta, sections }: LegalPageProps) {
  return (
    <div className="py-14 sm:py-20">
      <div className="wrap grid gap-10 lg:grid-cols-[280px_minmax(0,760px)] lg:justify-center">
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <Link
            to="/"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to Subiza
          </Link>
          <nav
            aria-label={`${meta.title} contents`}
            className="mt-5 hidden rounded-3xl border fine-rule bg-card p-4 lg:block"
          >
            <p className="text-sm font-semibold">On this page</p>
            <ul className="mt-3 space-y-1">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="block rounded-lg px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {section.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <article>
          <header className="border-b fine-rule pb-9">
            <p className="text-sm font-semibold text-primary-text">
              Last updated · {meta.lastUpdated}
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              {meta.title}
            </h1>
            <p className="lede mt-4 max-w-2xl">{meta.subtitle}</p>
            <label className="mt-6 block lg:hidden">
              <span className="mb-2 block text-sm font-semibold">Jump to a section</span>
              <select
                className="min-h-11 w-full rounded-xl border fine-rule bg-card px-3 text-base"
                onChange={(event) => {
                  if (event.target.value) window.location.hash = event.target.value
                }}
                defaultValue=""
              >
                <option value="" disabled>
                  Choose a section
                </option>
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.heading}
                  </option>
                ))}
              </select>
            </label>
          </header>

          <div className="mt-10 space-y-12">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-10">
                <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                  {section.heading}
                </h2>
                <div className="mt-4 space-y-4">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph} className="text-base leading-8 text-muted-foreground">
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </article>
      </div>
    </div>
  )
}
