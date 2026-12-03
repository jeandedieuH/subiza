import { Keyboard } from 'lucide-react'
import { useState } from 'react'
import { SectionShell } from '@/components/layout/section-shell'
import { INBOX_CAPABILITIES, KEYBOARD_SHORTCUTS } from '@/content/features'
import { cn } from '@/lib/utils'

export function InboxFeatureSection() {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selected = KEYBOARD_SHORTCUTS[selectedIndex] ?? KEYBOARD_SHORTCUTS[0]

  return (
    <SectionShell
      id="inbox"
      eyebrow="01 · AGENT WORKSPACE"
      title="Linear-grade inbox speed with 0 ms perceived triage."
      description="Powered by TanStack Query optimistic mutations, Zustand draft state, and typed ElysiaJS uWebSockets delta streams."
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* 4 Capability Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-6">
          {INBOX_CAPABILITIES.map((cap) => (
            <div key={cap.title} className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {cap.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {cap.description}
              </p>
            </div>
          ))}
        </div>

        {/* Interactive Keyboard Shortcut Explorer */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-md sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
              <Keyboard className="h-4 w-4 text-primary-text" />
              Interactive Keyboard Map
            </span>
            <span className="font-mono type-micro text-subtle-foreground">Press ? in Inbox</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {KEYBOARD_SHORTCUTS.map((item, idx) => {
              const active = idx === selectedIndex
              return (
                <button
                  key={item.keys}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={cn(
                    'flex flex-col items-start rounded-lg border p-2.5 text-left transition-colors cursor-pointer',
                    active
                      ? 'border-primary/50 bg-primary-subtle/50 text-foreground'
                      : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
                  )}
                >
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                    {item.keys}
                  </kbd>
                  <span className="mt-1.5 line-clamp-1 text-[11px] font-medium">{item.action}</span>
                </button>
              )
            })}
          </div>

          {selected ? (
            <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{selected.action}</p>
                <span className="rounded-full bg-primary-subtle px-2.5 py-0.5 font-mono type-micro text-primary-text">
                  {selected.latency}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {selected.detail}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </SectionShell>
  )
}
