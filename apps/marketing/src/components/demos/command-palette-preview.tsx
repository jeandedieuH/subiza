import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Inbox, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { HERO_DEMO_THREADS } from '@/content/demos'

interface CommandPalettePreviewProps {
  open: boolean
  onClose: () => void
  onSelectThread: (threadId: string) => void
  onApproveMcp: () => void
  statusOverrides?: Record<string, string>
}

interface PaletteAction {
  id: string
  label: string
  hint: string
  group: 'Conversations' | 'Actions' | 'Navigation'
  run: () => void
}

export function CommandPalettePreview({
  open,
  onClose,
  onSelectThread,
  onApproveMcp,
  statusOverrides = {}
}: CommandPalettePreviewProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const actions: ReadonlyArray<PaletteAction> = useMemo(() => {
    const threadActions = HERO_DEMO_THREADS.map((thread) => ({
      id: `thread-${thread.id}`,
      label: `Open ${thread.subject}`,
      hint: `${thread.contactName} · ${statusOverrides[thread.id] ?? thread.statusLabel}`,
      group: 'Conversations' as const,
      run: () => {
        onSelectThread(thread.id)
        onClose()
      }
    }))

    return [
      ...threadActions,
      {
        id: 'approve-refund',
        label: 'Approve refund for Elena Vance',
        hint: 'Reviewed action · up to $100',
        group: 'Actions' as const,
        run: () => {
          onSelectThread('conv_mcp_refund')
          onApproveMcp()
          onClose()
        }
      },
      {
        id: 'pricing-calculator',
        label: 'Open the pricing example',
        hint: 'Pricing · calculator',
        group: 'Navigation' as const,
        run: () => {
          onClose()
          void navigate({ to: '/pricing', hash: 'calculator' })
        }
      }
    ]
  }, [navigate, onApproveMcp, onClose, onSelectThread, statusOverrides])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return actions
    return actions.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    )
  }, [actions, query])

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent
        className="top-[18%] max-w-xl translate-y-0 p-0 overflow-hidden"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          inputRef.current?.focus()
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Command palette</DialogTitle>
          <DialogDescription>Search sample inbox conversations and actions</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3 border-b fine-rule px-4 py-3">
          <Search aria-hidden="true" className="size-4 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && filtered[0]) filtered[0].run()
            }}
            placeholder="Search conversations or actions"
            aria-label="Filter demo commands"
            className="min-h-10 flex-1 bg-transparent text-base text-foreground placeholder:text-subtle-foreground focus:outline-none"
          />
          <kbd className="rounded-md border fine-rule bg-muted px-2 py-1 text-xs text-muted-foreground">
            Esc
          </kbd>
        </div>

        <div className="max-h-[320px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              No matching conversations or actions.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-3">
                  {item.group === 'Conversations' ? (
                    <Inbox aria-hidden="true" className="size-4 shrink-0 text-primary-text" />
                  ) : (
                    <CheckCircle2
                      aria-hidden="true"
                      className="size-4 shrink-0 text-primary-text"
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {item.label}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.hint}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 text-xs text-subtle-foreground">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
