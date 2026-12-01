import type { ConversationSummaryDto } from '@subiza/shared'
import { Inbox, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useInboxStore } from '@/stores/inbox-store'

interface ConversationListProps {
  conversations: ConversationSummaryDto[]
  isLoading: boolean
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return `${diffSec}s`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${Math.floor(diffHr / 24)}d`
}

function priorityDotClass(priority: ConversationSummaryDto['priority']): string {
  if (priority === 'urgent') return 'bg-destructive'
  if (priority === 'high') return 'bg-warning'
  if (priority === 'low') return 'bg-muted-foreground'
  return 'bg-info'
}

export function ConversationList({ conversations, isLoading }: ConversationListProps) {
  const {
    activeView,
    searchQuery,
    selectedConversationId,
    setSearchQuery,
    setSelectedConversationId,
    setActiveSection
  } = useInboxStore()

  const viewLabel = activeView.replace(/_/g, ' ')

  return (
    <section className="flex w-80 shrink-0 flex-col border-r border-border bg-background">
      <header className="space-y-2 border-b border-border p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold capitalize">{viewLabel}</span>
          <span className="font-mono type-caption tabular-nums text-subtle-foreground">
            {conversations.length} threads
          </span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-subtle-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search contact or subject..."
            className="h-7 pl-7 text-xs"
          />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {isLoading ? (
          <div className="p-6 text-center text-xs text-subtle-foreground">
            Loading conversations...
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <Inbox className="mb-2 h-6 w-6 text-subtle-foreground" />
            <p className="text-xs font-medium text-muted-foreground">No conversations here</p>
            <p className="mt-1 type-caption text-subtle-foreground">
              Messages from your embeddable widget will appear instantly in real time.
            </p>
          </div>
        ) : (
          conversations.map((conv) => {
            const isSelected = conv.id === selectedConversationId
            const displayName = conv.contactName ?? conv.contactEmail ?? 'Visitor'
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  setActiveSection('inbox')
                  setSelectedConversationId(conv.id)
                }}
                className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-accent' : 'hover:bg-accent/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${priorityDotClass(conv.priority)}`}
                      title={`Priority: ${conv.priority}`}
                    />
                    <span className="truncate text-xs font-medium text-foreground">
                      {displayName}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono type-micro tabular-nums text-subtle-foreground">
                    {formatRelativeTime(conv.lastEventAt ?? conv.createdAt)}
                  </span>
                </div>

                <p className="truncate type-caption font-medium text-muted-foreground">
                  {conv.subject ?? 'Support conversation'}
                </p>

                <div className="flex items-center justify-between gap-2">
                  <p className="truncate type-caption text-subtle-foreground">
                    {conv.lastEventPreview ?? 'No messages yet'}
                  </p>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="rounded bg-card px-1 py-0.5 font-mono text-[9px] uppercase text-subtle-foreground border border-border">
                      {conv.channel}
                    </span>
                    {conv.assigneeName ? (
                      <span
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary-subtle text-[9px] font-semibold text-primary-text"
                        title={`Assigned to ${conv.assigneeName}`}
                      >
                        {conv.assigneeName.slice(0, 1).toUpperCase()}
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </section>
  )
}
