import type { ConversationStatus, ConversationSummaryDto, InboxView } from '@subiza/shared'
import { useNavigate } from '@tanstack/react-router'
import { Command } from 'cmdk'
import {
  CheckCircle2,
  Clock,
  Inbox,
  Keyboard,
  Moon,
  PanelRight,
  RotateCcw,
  StickyNote
} from 'lucide-react'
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

export function CommandPalette({
  activeView,
  conversations,
  selectedConversation,
  onUpdateStatus
}: CommandPaletteProps) {
  const {
    isCommandPaletteOpen,
    setCommandPaletteOpen,
    toggleInspector,
    focusComposer,
    setShortcutsModalOpen
  } = useInboxStore()
  const navigate = useNavigate()
  const toggleTheme = useUiStore((s) => s.toggleTheme)

  if (!isCommandPaletteOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24">
      <button
        type="button"
        aria-label="Close command palette"
        onClick={() => setCommandPaletteOpen(false)}
        className="fixed inset-0 bg-black/50"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay"
      >
        <Command className="flex flex-col">
          <Command.Input
            autoFocus
            placeholder="Type a command or jump to conversation..."
            className="h-11 w-full border-b border-border bg-transparent px-4 text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none"
          />
          <Command.List className="max-h-80 overflow-y-auto p-2 text-xs">
            <Command.Empty className="py-6 text-center text-xs text-subtle-foreground">
              No matching commands.
            </Command.Empty>

            {selectedConversation ? (
              <Command.Group
                heading="Current Conversation"
                className="type-micro text-subtle-foreground"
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
                  className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
                >
                  {selectedConversation.status === 'resolved' ? (
                    <RotateCcw className="h-3.5 w-3.5" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  )}
                  <span>
                    {selectedConversation.status === 'resolved'
                      ? 'Reopen conversation'
                      : 'Resolve conversation'}
                  </span>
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
                  className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
                >
                  <Clock className="h-3.5 w-3.5 text-warning" />
                  <span>Snooze for 1 hour</span>
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    focusComposer('note')
                    setCommandPaletteOpen(false)
                  }}
                  className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
                >
                  <StickyNote className="h-3.5 w-3.5 text-warning" />
                  <span>Write internal note</span>
                </Command.Item>
              </Command.Group>
            ) : null}

            <Command.Group
              heading="Navigation & UI"
              className="mt-2 type-micro text-subtle-foreground"
            >
              <Command.Item
                onSelect={() => {
                  void navigate({
                    to: '/inbox/$view/{-$conversationId}',
                    params: { view: 'my_inbox', conversationId: undefined }
                  })
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
              >
                <Inbox className="h-3.5 w-3.5" />
                <span>Go to My Inbox</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  void navigate({
                    to: '/inbox/$view/{-$conversationId}',
                    params: { view: 'all_open', conversationId: undefined }
                  })
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
              >
                <Inbox className="h-3.5 w-3.5" />
                <span>Go to All Open</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  toggleInspector()
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
              >
                <PanelRight className="h-3.5 w-3.5" />
                <span>Toggle Context Inspector</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  toggleTheme()
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
              >
                <Moon className="h-3.5 w-3.5" />
                <span>Toggle Dark / Light Theme</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setShortcutsModalOpen(true)
                  setCommandPaletteOpen(false)
                }}
                className="flex cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Show Keyboard Shortcuts</span>
              </Command.Item>
            </Command.Group>

            {conversations.length > 0 ? (
              <Command.Group
                heading="Conversations"
                className="mt-2 type-micro text-subtle-foreground"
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
                    className="flex cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-2 text-xs text-foreground aria-selected:bg-accent"
                  >
                    <span className="truncate">
                      {c.contactName ?? c.contactEmail ?? 'Visitor'} —{' '}
                      {c.subject ?? c.lastEventPreview}
                    </span>
                    <span className="font-mono type-micro text-subtle-foreground">{c.status}</span>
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
