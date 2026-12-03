import { Check, Minus } from 'lucide-react'
import { Fragment, useState } from 'react'
import { SectionShell } from '@/components/layout/section-shell'
import { COMPARISON_GROUPS, type ComparisonRow } from '@/content/pricing'
import { cn } from '@/lib/utils'

const TIER_COLUMNS = [
  { key: 'selfHosted', label: 'Self-Hosted' },
  { key: 'starter', label: 'Starter' },
  { key: 'growth', label: 'Growth' },
  { key: 'scale', label: 'Scale' },
  { key: 'enterprise', label: 'Enterprise' }
] as const

type TierColumnKey = (typeof TIER_COLUMNS)[number]['key']

function CellValue({ value }: { value: string | boolean }) {
  if (value === true) {
    return (
      <span className="inline-flex items-center justify-center text-success">
        <Check aria-hidden="true" className="h-4 w-4" />
        <span className="sr-only">Included</span>
      </span>
    )
  }
  if (value === false) {
    return (
      <span className="inline-flex items-center justify-center text-subtle-foreground/60">
        <Minus aria-hidden="true" className="h-4 w-4" />
        <span className="sr-only">Not included</span>
      </span>
    )
  }
  return <span className="font-mono type-caption text-foreground">{value}</span>
}

function getRowValue(row: ComparisonRow, key: TierColumnKey): string | boolean {
  return row[key]
}

export function ComparisonMatrix() {
  const [mobileTier, setMobileTier] = useState<TierColumnKey>('growth')

  return (
    <SectionShell
      withTopBorder
      eyebrow="FEATURE MATRIX"
      title="Compare every capability across Self-Hosted and Cloud."
      description="No gated core features—Apache-2.0 includes the full inbox, widget, RAG, and MCP stack."
    >
      {/* Mobile Tier Switcher */}
      <div className="lg:hidden">
        <div className="mb-4 flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5">
          {TIER_COLUMNS.map((col) => (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileTier(col.key)}
              className={cn(
                'shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                mobileTier === col.key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {col.label}
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {COMPARISON_GROUPS.map((group) => (
            <div
              key={group.title}
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="border-b border-border bg-muted/40 px-4 py-2.5 font-mono type-caption font-semibold text-primary-text">
                {group.title}
              </div>
              <div className="divide-y divide-border/70">
                {group.rows.map((row) => (
                  <div
                    key={row.feature}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    <span className="text-xs text-foreground">{row.feature}</span>
                    <div className="shrink-0">
                      <CellValue value={getRowValue(row, mobileTier)} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Desktop Matrix Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-sm lg:block">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-16 z-20 border-b border-border bg-card/95 backdrop-blur">
            <tr>
              <th className="w-[36%] px-5 py-4 font-mono type-caption uppercase tracking-wider text-muted-foreground">
                Capability
              </th>
              {TIER_COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    'px-4 py-4 text-center text-sm font-semibold',
                    col.key === 'growth' ? 'text-primary-text' : 'text-foreground'
                  )}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/80">
            {COMPARISON_GROUPS.map((group) => (
              <Fragment key={group.title}>
                <tr className="bg-muted/45">
                  <td
                    colSpan={6}
                    className="px-5 py-2.5 font-mono type-caption font-semibold uppercase tracking-wider text-primary-text"
                  >
                    {group.title}
                  </td>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.feature} className="transition-colors hover:bg-muted/20">
                    <td className="px-5 py-3 text-sm text-foreground">{row.feature}</td>
                    {TIER_COLUMNS.map((col) => (
                      <td key={col.key} className="px-4 py-3 text-center">
                        <CellValue value={getRowValue(row, col.key)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </SectionShell>
  )
}
