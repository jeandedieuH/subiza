import { BookOpenCheck, Globe } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'
import { Badge } from '@/components/ui/badge'
import { HELP_CENTER_SOURCES, LLMS_TXT_PREVIEW } from '@/content/features'

export function HelpCenterFeatureSection() {
  return (
    <SectionShell
      id="help-center"
      withTopBorder
      title="Publish the answer once. Use it everywhere."
      description="A help center gives customers a reliable self-service answer and gives AI better source material for future replies."
    >
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <div className="rounded-[28px] border fine-rule bg-card p-6 shadow-[0_24px_55px_-40px_rgb(21_47_41/0.55)]">
          <div className="flex items-center justify-between gap-3 border-b fine-rule pb-4">
            <div>
              <p className="font-semibold">Change a delivery address</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Draft article · orders collection
              </p>
            </div>
            <Badge tone="accent">Ready for review</Badge>
          </div>
          <div className="prose-like mt-5 space-y-4 text-[15px] leading-relaxed">
            <p className="text-muted-foreground">
              Customers can change a delivery address while an order is still pending. Once the
              courier receives the parcel, the team needs to review the request manually.
            </p>
            <div className="rounded-2xl bg-leaf p-4 dark:bg-leaf/35">
              <p className="font-semibold">Suggested reply</p>
              <p className="mt-1 text-muted-foreground">
                “Yes—please confirm the new street address and postal code, and we’ll update the
                order before dispatch.”
              </p>
            </div>
            <div className="flex items-center justify-between border-t fine-rule pt-4">
              <span className="text-sm text-muted-foreground">Used in 18 conversations</span>
              <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                Publish
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-[28px] border fine-rule bg-accent/70 p-6 dark:bg-accent/35">
            <div className="flex items-center gap-2 text-primary-text">
              <BookOpenCheck aria-hidden="true" className="size-5" />
              <h3 className="text-xl font-semibold text-foreground">A practical publishing flow</h3>
            </div>
            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {HELP_CENTER_SOURCES.map((source) => (
                <div
                  key={source}
                  className="rounded-xl border fine-rule bg-card px-3 py-3 text-sm font-medium"
                >
                  {source}
                </div>
              ))}
            </div>
          </div>
          <details className="rounded-[28px] border fine-rule bg-card p-6">
            <summary className="flex cursor-pointer items-center gap-2 font-semibold">
              <Globe aria-hidden="true" className="size-4 text-primary-text" />
              Technical publishing details
            </summary>
            <pre className="mt-4 min-w-0 overflow-x-auto rounded-2xl bg-ink p-4 text-xs leading-relaxed text-[#eaf4ed]">
              <code>{LLMS_TXT_PREVIEW}</code>
            </pre>
          </details>
        </div>
      </div>
    </SectionShell>
  )
}
