import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type { ConversationStatus, ConversationSummaryDto, InboxView } from '@subiza/shared'
import { useNavigate } from '@tanstack/react-router'
import { Command } from 'cmdk'
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Code2,
  GitBranch,
  Inbox,
  Keyboard,
  Layers,
  Mail,
  Megaphone,
  Moon,
  PanelLeft,
  PanelRight,
  Plug,
  RotateCcw,
  ScrollText,
  Search,
  Shield,
  StickyNote,
  Sun,
  Tag,
  UserCheck,
  Users,
  Workflow
} from 'lucide-react'
import { useEffect } from 'react'
import { Badge } from '@/components/ui/badge'
import { useInboxStore } from '@/stores/inbox-store'
import { useUiStore } from '@/stores/ui-store'

interface CommandPaletteProps {
  activeView: InboxView
  conversations: ConversationSummaryDto[]
  selectedConversation: ConversationSummaryDto | null
  onUpdateStatus: (
    conversationId: string,
    status: ConversationStatus,
    snoozedUntil?: string | null
  ) => void
}

const NAV_COMMANDS = [
  { label: msg`Go to My Inbox`, to: 'my_inbox', kind: 'inbox', icon: UserCheck },
  { label: msg`Go to All Open`, to: 'all_open', kind: 'inbox', icon: Layers },
  { label: msg`Knowledge Base`, to: '/knowledge', kind: 'route', icon: BookOpen },
  { label: msg`AI Engine`, to: '/ai', kind: 'route', icon: Bot },
  { label: msg`MCP Tools`, to: '/mcp', kind: 'route', icon: Plug },
  { label: msg`Workflows & SLA`, to: '/workflows', kind: 'route', icon: Workflow },
  { label: msg`Proactive Triggers`, to: '/proactive', kind: 'route', icon: Megaphone },
  { label: msg`Channels & Widget`, to: '/channels', kind: 'route', icon: Mail },
  { label: msg`Engineering Integrations`, to: '/integrations', kind: 'route', icon: GitBranch },
  { label: msg`Analytics Dashboard`, to: '/analytics', kind: 'route', icon: BarChart3 },
  { label: msg`Workspace Settings`, to: '/settings', kind: 'route', icon: Building2 },
  { label: msg`Teams & Members`, to: '/teams', kind: 'route', icon: Users },
  { label: msg`Developer Platform`, to: '/developer', kind: 'route', icon: Code2 },
  { label: msg`Privacy & Retention`, to: '/privacy', kind: 'route', icon: Shield },
  { label: msg`Audit Log`, to: '/audit-log', kind: 'route', icon: ScrollText }
] as const

export function CommandPalette({
  activeView,
  conversations,
  selectedConversation,
  onUpdateStatus
}: CommandPaletteProps) {
  const { t } = useLingui()
  const {
    isCommandPaletteOpen,
    isInspectorOpen,
    setCommandPaletteOpen,
    toggleInspector,
    focusComposer,
    setShortcutsModalOpen
  } = useInboxStore()
  const navigate = useNavigate()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)

  useEffect(() => {
    if (!isCommandPaletteOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setCommandPaletteOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isCommandPaletteOpen, setCommandPaletteOpen])

  if (!isCommandPaletteOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-20 sm:pt-24">
      <button
        type="button"
        aria-label={t`Close command palette`}
        onClick={() => setCommandPaletteOpen(false)}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t`Command palette`}
        className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-border/90 bg-popover text-popover-foreground shadow-overlay"
      >
        <div aria-hidden="true" className="gold-hairline pointer-events-none h-px w-full" />
        <Command className="flex flex-col">
          <div className="flex items-center gap-2.5 border-b border-border/80 px-4">
            <Search className="h-4 w-4 shrink-0 text-primary-text" />
            <Command.Input
              autoFocus
              placeholder={t`Type a command, page, or jump to conversation...`}
              className="h-12 w-full bg-transparent text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none"
            />
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro text-subtle-foreground">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-96 overflow-y-auto p-2 text-xs">
            <Command.Empty className="py-8 text-center text-xs text-subtle-foreground">
              <Trans>No matching commands or threads.</Trans>
            </Command.Empty>

            {selectedConversation ? (
              <Command.Group
                heading={t`Current Conversation`}
                className="px-1.5 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground"
              >
                <Command.Item
                  onSelect={() => {
                    onUpdateStatus(
                      selectedConversation.id,
                      selectedConversation.status === 'resolved' ? 'open' : 'resolved',
                      null
                    )
                    setCommandPaletteOpen(false)
                  }}
                  className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    {selectedConversation.status === 'resolved' ? (
                      <RotateCcw className="h-3.5 w-3.5 text-subtle-foreground" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                    )}
                    <span>
                      {selectedConversation.status === 'resolved' ? (
                        <Trans>Reopen conversation</Trans>
                      ) : (
                        <Trans>Resolve conversation</Trans>
                      )}
                    </span>
                  </span>
                  <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                    E
                  </kbd>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    onUpdateStatus(
                      selectedConversation.id,
                      'snoozed',
                      new Date(Date.now() + 60 * 60 * 1000).toISOString()
                    )
                    setCommandPaletteOpen(false)
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    <Clock className="h-3.5 w-3.5 text-warning" />
                    <span>
                      <Trans>Snooze for 1 hour</Trans>
                    </span>
                  </span>
                  <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                    H
                  </kbd>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    focusComposer('note')
                    setCommandPaletteOpen(false)
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    <StickyNote className="h-3.5 w-3.5 text-warning" />
                    <span>
                      <Trans>Write internal note</Trans>
                    </span>
                  </span>
                  <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                    N
                  </kbd>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    if (!isInspectorOpen) toggleInspector()
                    setCommandPaletteOpen(false)
                    window.dispatchEvent(new CustomEvent('subiza:focus-label'))
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    <Tag className="h-3.5 w-3.5 text-primary-text" />
                    <span>
                      <Trans>Add label to conversation</Trans>
                    </span>
                  </span>
                  <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                    L
                  </kbd>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    void navigate({ to: '/integrations' })
                    setCommandPaletteOpen(false)
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                >
                  <span className="flex items-center gap-2.5">
                    <GitBranch className="h-3.5 w-3.5 text-subtle-foreground" />
                    <span>
                      <Trans>Link GitHub or Linear issue</Trans>
                    </span>
                  </span>
                </Command.Item>
              </Command.Group>
            ) : null}

            <Command.Group
              heading={t({
                message: 'Navigation',
                comment: 'Command palette section heading for route navigation commands'
              })}
              className="mt-2 px-1.5 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground"
            >
              {NAV_COMMANDS.map((item) => {
                const Icon = item.icon
                return (
                  <Command.Item
                    key={item.to}
                    onSelect={() => {
                      if (item.kind === 'inbox') {
                        void navigate({
                          to: '/inbox/$view/{-$conversationId}',
                          params: { view: item.to, conversationId: undefined }
                        })
                      } else {
                        void navigate({ to: item.to })
                      }
                      setCommandPaletteOpen(false)
                    }}
                    className="mt-0.5 flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                  >
                    <Icon className="h-3.5 w-3.5 text-subtle-foreground" />
                    <span>{t(item.label)}</span>
                  </Command.Item>
                )
              })}
            </Command.Group>

            <Command.Group
              heading={t({
                message: 'Interface',
                comment: 'Command palette section heading for UI/appearance commands'
              })}
              className="mt-2 px-1.5 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground"
            >
              <Command.Item
                onSelect={() => {
                  toggleSidebar()
                  setCommandPaletteOpen(false)
                }}
                className="mt-0.5 flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
              >
                <span className="flex items-center gap-2.5">
                  <PanelLeft className="h-3.5 w-3.5 text-subtle-foreground" />
                  <span>
                    <Trans>Toggle Secondary Sidebar</Trans>
                  </span>
                </span>
                <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                  ⌘B
                </kbd>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  toggleInspector()
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
              >
                <span className="flex items-center gap-2.5">
                  <PanelRight className="h-3.5 w-3.5 text-subtle-foreground" />
                  <span>
                    <Trans>Toggle Contact Details</Trans>
                  </span>
                </span>
                <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                  ⌘.
                </kbd>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  toggleTheme()
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
              >
                {theme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5 text-primary-text" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-subtle-foreground" />
                )}
                <span>
                  {theme === 'dark' ? (
                    <Trans>Switch to Light Theme</Trans>
                  ) : (
                    <Trans>Switch to Dark Theme</Trans>
                  )}
                </span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setShortcutsModalOpen(true)
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard className="h-3.5 w-3.5 text-subtle-foreground" />
                  <span>
                    <Trans>Show Keyboard Shortcuts</Trans>
                  </span>
                </span>
                <kbd className="rounded border border-border bg-muted px-1 font-mono type-micro text-subtle-foreground">
                  ?
                </kbd>
              </Command.Item>
            </Command.Group>

            {conversations.length > 0 ? (
              <Command.Group
                heading={t`Recent Conversations`}
                className="mt-2 px-1.5 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground"
              >
                {conversations.slice(0, 10).map((c) => (
                  <Command.Item
                    key={c.id}
                    onSelect={() => {
                      void navigate({
                        to: '/inbox/$view/{-$conversationId}',
                        params: { view: activeView, conversationId: c.id }
                      })
                      setCommandPaletteOpen(false)
                    }}
                    className="mt-0.5 flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-normal normal-case tracking-normal text-foreground aria-selected:bg-accent"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Inbox className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                      <span className="truncate">
                        {c.contactName ??
                          c.contactEmail ??
                          t({
                            message: 'Visitor',
                            comment: 'Fallback display name for an unidentified chat visitor'
                          })}{' '}
                        — {c.subject ?? c.lastEventPreview}
                      </span>
                    </span>
                    <Badge pill>{c.status}</Badge>
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
