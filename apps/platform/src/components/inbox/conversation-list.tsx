import type { ConversationChannel, ConversationSummaryDto, InboxView } from '@subiza/shared'
import { Link } from '@tanstack/react-router'
import { Globe, Inbox, Mail, MessageCircle, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useInboxStore } from '@/stores/inbox-store'

interface ConversationListProps {
  conversations: ConversationSummaryDto[]
  isLoading: boolean
  activeView: InboxView
  selectedConversationId: string | null
}

type ChannelFilter = 'all' | ConversationChannel

const CHANNEL_FILTERS: ReadonlyArray<{ id: ChannelFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'widget', label: 'Widget' },
  { id: 'email', label: 'Email' },
  { id: 'whatsapp', label: 'WhatsApp' }
]

const VIEW_LABELS: Record<InboxView, string> = {
  my_inbox: 'My Inbox',
  unassigned: 'Unassigned',
  pending_ai: 'Pending AI',
  snoozed: 'Snoozed',
  all_open: 'All Open',
  resolved: 'Resolved'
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
  if (priority === 'low') return 'bg-subtle-foreground'
  return 'bg-info'
}

function ChannelMiniIcon({ channel }: { channel: ConversationChannel }) {
  if (channel === 'email') return <Mail className="h-2.5 w-2.5 text-info" />
  if (channel === 'whatsapp') return <MessageCircle className="h-2.5 w-2.5 text-success" />
  return <Globe className="h-2.5 w-2.5 text-primary-text" />
}

export function ConversationList({
  conversations,
  isLoading,
  activeView,
  selectedConversationId
}: ConversationListProps) {
  const { searchQuery, setSearchQuery } = useInboxStore()
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all')

  const filteredConversations = useMemo(() => {
    if (channelFilter === 'all') return conversations
    return conversations.filter((conv) => conv.channel === channelFilter)
  }, [channelFilter, conversations])

  return (
    <section
      aria-label="Conversations"
      className={cn(
        'shrink-0 flex-col border-r border-border/80 bg-background',
        selectedConversationId ? 'hidden md:flex md:w-[328px]' : 'flex w-full md:w-[328px]'
      )}
    >
      <header className="space-y-2.5 border-b border-border/80 bg-card/40 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold tracking-tight text-foreground">
              {VIEW_LABELS[activeView]}
            </h2>
            <Badge pill>{filteredConversations.length}</Badge>
          </div>
          <span className="font-mono type-micro text-subtle-foreground">J / K</span>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search contact or subject..."
            className="h-8 pl-8 pr-7 text-xs"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto">
          {CHANNEL_FILTERS.map((filter) => {
            const isActive = channelFilter === filter.id
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => setChannelFilter(filter.id)}
                className={cn(
                  'cursor-pointer rounded-md px-2 py-1 type-micro font-medium transition-colors',
                  isActive
                    ? 'bg-accent text-foreground'
                    : 'text-subtle-foreground hover:bg-accent/50 hover:text-foreground'
                )}
              >
                {filter.label}
              </button>
            )
          })}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto divide-y divide-border/60">
        {isLoading ? (
          <div className="space-y-1 p-2">
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="flex items-start gap-2.5 rounded-lg p-2.5">
                <Skeleton className="h-8 w-8 rounded-full shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-8" />
                  </div>
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Inbox className="h-4 w-4" />}
              title={channelFilter === 'all' ? 'No conversations here' : 'No matching threads'}
              description={
                searchQuery
                  ? 'Try adjusting your search query or clearing active filters.'
                  : 'Incoming widget, email, and WhatsApp threads will appear here in real time.'
              }
            />
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isSelected = conv.id === selectedConversationId
            const displayName = conv.contactName ?? conv.contactEmail ?? 'Visitor'
            return (
              <Link
                key={conv.id}
                to="/inbox/$view/{-$conversationId}"
                params={{ view: activeView, conversationId: conv.id }}
                className={cn(
                  'group relative flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors',
                  isSelected
                    ? 'bg-accent/85 before:absolute before:inset-y-0 before:left-0 before:w-[2.5px] before:bg-primary'
                    : 'hover:bg-accent/45'
                )}
              >
                <div className="relative mt-0.5 shrink-0">
                  <Avatar name={displayName} size="md" />
                  <span
                    className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card shadow-sm"
                    title={conv.channel}
                  >
                    <ChannelMiniIcon channel={conv.channel} />
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={cn(
                          'h-1.5 w-1.5 shrink-0 rounded-full',
                          priorityDotClass(conv.priority)
                        )}
                        title={`Priority: ${conv.priority}`}
                      />
                      <span
                        className={cn(
                          'truncate text-xs text-foreground',
                          isSelected ? 'font-semibold' : 'font-medium'
                        )}
                      >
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
                      {conv.tags.slice(0, 1).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-border/80 bg-card px-1.5 py-0.5 font-mono text-[9px] text-subtle-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                      {conv.assigneeName ? (
                        <Avatar
                          name={conv.assigneeName}
                          size="xs"
                          tone="gold"
                          className="h-4 w-4 text-[8px]"
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
              </Link>
            )
          })
        )}
      </div>
    </section>
  )
}
