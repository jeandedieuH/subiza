import { useNavigate } from '@tanstack/react-router'
import { Calculator, CheckCircle2, Command, Search, Sparkles, SunMoon, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useThemeStore } from '@/stores/theme-store'

interface CommandPalettePreviewProps {
  open: boolean
  onClose: () => void
  onSelectThread: (threadId: string) => void
  onApproveMcp: () => void
}

interface PaletteAction {
  id: string
  label: string
  hint: string
  shortcut: string
  group: 'Threads' | 'Actions' | 'Navigation'
  run: () => void
}

export function CommandPalettePreview({
  open,
  onClose,
  onSelectThread,
  onApproveMcp
}: CommandPalettePreviewProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
  }, [open])

  const actions: ReadonlyArray<PaletteAction> = useMemo(
    () => [
      {
        id: 'thread-mcp',
        label: 'Open #INV-4092 Duplicate Charge (MCP Approval)',
        hint: 'Elena Vance · Pending AI',
        shortcut: '1',
        group: 'Threads',
        run: () => {
          onSelectThread('conv_mcp_refund')
          onClose()
        }
      },
      {
        id: 'thread-rag',
        label: 'Open Custom Domain TLS + ERR_RLS_401',
        hint: 'David Park · Caddy TLS · AI Resolved',
        shortcut: '2',
        group: 'Threads',
        run: () => {
          onSelectThread('conv_rag_caddy')
          onClose()
        }
      },
      {
        id: 'thread-slack',
        label: 'Open Webhook Replay Jitter (Slack + ENG-418)',
        hint: 'Marcus Reid · Escalated',
        shortcut: '3',
        group: 'Threads',
        run: () => {
          onSelectThread('conv_slack_linear')
          onClose()
        }
      },
      {
        id: 'approve-mcp',
        label: 'Approve & Execute stripe.create_refund ($48.00)',
        hint: 'MCP Tool Policy · Within $100 cap',
        shortcut: 'E',
        group: 'Actions',
        run: () => {
          onSelectThread('conv_mcp_refund')
          onApproveMcp()
          onClose()
        }
      },
      {
        id: 'toggle-theme',
        label: 'Toggle Dark / Light Appearance',
        hint: 'Obsidian #0B0C0E ↔ Paper #FAFAFA',
        shortcut: 'T',
        group: 'Actions',
        run: () => {
          toggleTheme()
          onClose()
        }
      },
      {
        id: 'goto-pricing',
        label: 'Open BYOK vs Intercom Savings Calculator',
        hint: '/pricing#calculator',
        shortcut: 'P',
        group: 'Navigation',
        run: () => {
          onClose()
          void navigate({ to: '/pricing', hash: 'calculator' })
        }
      }
    ],
    [navigate, onApproveMcp, onClose, onSelectThread, toggleTheme]
  )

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

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-label="Subiza Command Palette Demo"
      className="absolute inset-0 z-20 flex items-start justify-center p-4 pt-12"
    >
      <button
        type="button"
        aria-label="Close command palette backdrop"
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px] cursor-default"
      />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-overlay">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                onClose()
              } else if (event.key === 'Enter' && filtered[0]) {
                filtered[0].run()
              }
            }}
            placeholder="Type a command or jump to thread..."
            aria-label="Filter demo commands"
            className="flex-1 bg-transparent text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none sm:text-sm"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-64 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              No matching demo commands.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.run}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {item.group === 'Threads' ? (
                    <Command className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                  ) : item.id === 'approve-mcp' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                  ) : item.id === 'toggle-theme' ? (
                    <SunMoon className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                  ) : (
                    <Calculator className="h-3.5 w-3.5 shrink-0 text-info" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{item.label}</p>
                    <p className="truncate font-mono type-caption text-muted-foreground">
                      {item.hint}
                    </p>
                  </div>
                </div>
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro text-muted-foreground">
                  {item.shortcut}
                </kbd>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3 py-1.5 font-mono type-micro text-subtle-foreground">
          <span className="inline-flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-primary-text" />
            Interactive cmdk preview
          </span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  )
}
