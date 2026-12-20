import type { MessageDescriptor } from '@lingui/core'
import { msg, plural } from '@lingui/core/macro'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  type ConversationChannel,
  type ConversationPriority,
  type ConversationStatus,
  type ConversationSummaryDto,
  type InboxView,
  type TeamSummary,
  type WorkspaceLabelDto,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Bot, Filter, Globe, Inbox, Mail, MessageCircle, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FilterBuilderDialog } from '@/components/inbox/filter-builder-dialog'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { bulkUpdateConversations } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

interface ConversationListProps {
  workspaceId: string
  conversations: ConversationSummaryDto[]
  isLoading: boolean
  activeView: InboxView
  selectedConversationId: string | null
  members: WorkspaceMemberSummaryDto[]
  teams: TeamSummary[]
  labels: WorkspaceLabelDto[]
}

type ChannelFilter = 'all' | ConversationChannel

const ROW_HEIGHT = 82
const VIRTUAL_THRESHOLD = 60
const OVERSCAN = 6

const CHANNEL_FILTERS: ReadonlyArray<{ id: ChannelFilter; label: MessageDescriptor }> = [
  { id: 'all', label: msg`All` },
  { id: 'widget', label: msg`Widget` },
  { id: 'email', label: msg`Email` },
  { id: 'whatsapp', label: msg`WhatsApp` },
  { id: 'instagram', label: msg`Instagram` },
  { id: 'facebook_messenger', label: msg`Messenger` },
  { id: 'telegram', label: msg`Telegram` },
  { id: 'twilio_sms', label: msg`SMS` },
  { id: 'slack', label: msg`Slack` },
  { id: 'discord', label: msg`Discord` }
]

const VIEW_LABELS: Record<InboxView, MessageDescriptor> = {
  my_inbox: msg`My Inbox`,
  participating: msg`Participating`,
  unassigned: msg`Unassigned`,
  pending_ai: msg`Pending AI`,
  snoozed: msg`Snoozed`,
  all_open: msg`All Open`,
  resolved: msg`Resolved`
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
  if (channel === 'instagram' || channel === 'facebook_messenger' || channel === 'telegram') {
    return <MessageCircle className="h-2.5 w-2.5 text-primary-text" />
  }
  if (channel === 'twilio_sms') return <MessageCircle className="h-2.5 w-2.5 text-warning" />
  if (channel === 'slack' || channel === 'discord') {
    return <Bot className="h-2.5 w-2.5 text-info" />
  }
  return <Globe className="h-2.5 w-2.5 text-primary-text" />
}

export function ConversationList({
  workspaceId,
  conversations,
  isLoading,
  activeView,
  selectedConversationId,
  members,
  teams,
  labels
}: ConversationListProps) {
  const { t, i18n } = useLingui()
  const queryClient = useQueryClient()
  const {
    searchQuery,
    setSearchQuery,
    activeFilters,
    clearActiveFilters,
    selectedConversationIds,
    toggleConversationSelection,
    setSelectedConversationIds,
    clearConversationSelection
  } = useInboxStore()
  const [draftSearch, setDraftSearch] = useState(searchQuery)
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(640)
  const listRef = useRef<HTMLDivElement | null>(null)

  const bulkMutation = useMutation({
    mutationFn: (input: Parameters<typeof bulkUpdateConversations>[1]) =>
      bulkUpdateConversations(workspaceId, input),
    onSuccess: (res) => {
      clearConversationSelection()
      void queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
      toast.success(
        plural(res.updatedCount, {
          one: 'Updated # conversation',
          other: 'Updated # conversations'
        })
      )
    },
    onError: (err) => {
      toast.error(t`Bulk update failed`, err instanceof Error ? err.message : t`Request failed`)
    }
  })

  const activeFilterCount = Object.values(activeFilters).filter(Boolean).length

  useEffect(() => {
    setDraftSearch(searchQuery)
  }, [searchQuery])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (draftSearch !== searchQuery) {
        setSearchQuery(draftSearch)
      }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [draftSearch, searchQuery, setSearchQuery])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    setViewportHeight(el.clientHeight || 640)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height
      if (h) setViewportHeight(h)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const filteredConversations = useMemo(() => {
    if (channelFilter === 'all') return conversations
    return conversations.filter((conv) => conv.channel === channelFilter)
  }, [channelFilter, conversations])

  const shouldVirtualize = filteredConversations.length > VIRTUAL_THRESHOLD
  const startIndex = shouldVirtualize
    ? Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
    : 0
  const endIndex = shouldVirtualize
    ? Math.min(
        filteredConversations.length,
        Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
      )
    : filteredConversations.length
  const visibleConversations = filteredConversations.slice(startIndex, endIndex)
  const topSpacerPx = startIndex * ROW_HEIGHT
  const bottomSpacerPx = (filteredConversations.length - endIndex) * ROW_HEIGHT

  return (
    <section
      aria-label={t({
        message: 'Conversations',
        comment: 'ARIA label for the inbox conversation list pane'
      })}
      className={cn(
        'shrink-0 flex-col border-e border-border/80 bg-background',
        selectedConversationId ? 'hidden md:flex md:w-82' : 'flex w-full md:w-82'
      )}
    >
      <header className="space-y-2.5 border-b border-border/80 bg-card/40 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {filteredConversations.length > 0 ? (
              <input
                type="checkbox"
                aria-label={t`Select all conversations`}
                checked={
                  filteredConversations.length > 0 &&
                  filteredConversations.every((c) => selectedConversationIds.includes(c.id))
                }
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedConversationIds(filteredConversations.map((c) => c.id))
                  } else {
                    clearConversationSelection()
                  }
                }}
                className="h-3.5 w-3.5 cursor-pointer accent-primary"
              />
            ) : null}
            <h2 className="text-xs font-semibold tracking-tight text-foreground">
              {i18n._(VIEW_LABELS[activeView])}
            </h2>
            <Badge pill>{filteredConversations.length}</Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant={activeFilterCount > 0 ? 'primary' : 'ghost'}
              size="xs"
              onClick={() => setFilterOpen(true)}
              aria-label={t`Filter conversations`}
              className="h-6 px-1.5"
            >
              <Filter className="h-3 w-3" />
              {activeFilterCount > 0 ? <span>{activeFilterCount}</span> : null}
            </Button>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={clearActiveFilters}
                className="cursor-pointer type-micro text-subtle-foreground hover:text-foreground"
              >
                <Trans comment="Button clearing active inbox filters">Clear</Trans>
              </button>
            ) : null}
            <span className="font-mono type-micro text-subtle-foreground">J / K</span>
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
          <Input
            value={draftSearch}
            onChange={(e) => setDraftSearch(e.target.value)}
            placeholder={t`Search contact or subject...`}
            className="h-8 ps-8 pe-7 text-xs"
          />
          {draftSearch ? (
            <button
              type="button"
              aria-label={t`Clear search`}
              onClick={() => {
                setDraftSearch('')
                setSearchQuery('')
              }}
              className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle-foreground hover:text-foreground"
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
                {i18n._(filter.label)}
              </button>
            )
          })}
        </div>
      </header>

      <div
        ref={listRef}
        onScroll={(e) => {
          if (shouldVirtualize) setScrollTop(e.currentTarget.scrollTop)
        }}
        className="flex-1 overflow-y-auto divide-y divide-border/60"
      >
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
              title={channelFilter === 'all' ? t`No conversations here` : t`No matching threads`}
              description={
                searchQuery
                  ? t`Try adjusting your search query or clearing active filters.`
                  : t`Incoming widget, email, and WhatsApp threads will appear here in real time.`
              }
            />
          </div>
        ) : (
          <>
            {topSpacerPx > 0 ? <div style={{ height: topSpacerPx }} aria-hidden="true" /> : null}
            {visibleConversations.map((conv) => {
              const isSelected = conv.id === selectedConversationId
              const isChecked = selectedConversationIds.includes(conv.id)
              const displayName =
                conv.contactName ??
                conv.contactEmail ??
                t({ message: 'Visitor', comment: 'Fallback display name for anonymous contact' })
              const hasSlaBreach = conv.tags.includes('sla:breached')
              const hasSlaWarning = !hasSlaBreach && conv.tags.includes('sla:warning')

              return (
                <div
                  key={conv.id}
                  className={cn(
                    'group relative flex w-full items-start gap-2 px-3 py-3 text-start transition-colors',
                    isSelected
                      ? 'bg-accent/85 before:absolute before:inset-y-0 before:start-0 before:w-[2.5px] before:bg-primary'
                      : 'hover:bg-accent/45'
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={t({
                      message: `Select ${displayName}`,
                      comment: 'ARIA label for checkbox selecting a conversation row'
                    })}
                    checked={isChecked}
                    onChange={() => toggleConversationSelection(conv.id)}
                    className="mt-2 h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                  />
                  <Link
                    to="/inbox/$view/{-$conversationId}"
                    params={{ view: activeView, conversationId: conv.id }}
                    className="flex min-w-0 flex-1 items-start gap-2.5"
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
                          {conv.unread ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-primary"
                              title={t({
                                message: 'Unread',
                                comment: 'Tooltip for unread conversation dot indicator'
                              })}
                            />
                          ) : (
                            <span
                              className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-full',
                                priorityDotClass(conv.priority)
                              )}
                              title={t({
                                message: `Priority: ${conv.priority}`,
                                comment: 'Tooltip for conversation priority dot indicator'
                              })}
                            />
                          )}
                          <span
                            className={cn(
                              'truncate text-xs text-foreground',
                              isSelected || conv.unread ? 'font-semibold' : 'font-medium'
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
                        {conv.subject ?? t`Support conversation`}
                      </p>

                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate type-caption text-subtle-foreground">
                          {conv.lastEventPreview ?? t`No messages yet`}
                        </p>
                        <div className="flex shrink-0 items-center gap-1">
                          {conv.status === 'pending_ai' ? (
                            <span
                              title={t`AI active`}
                              className="inline-flex items-center gap-0.5 rounded border border-info/40 bg-info-subtle/60 px-1 py-0.5 font-mono text-[9px] text-info"
                            >
                              <Bot className="h-2.5 w-2.5" />
                              AI
                            </span>
                          ) : null}
                          {hasSlaBreach ? (
                            <span className="rounded border border-destructive/40 bg-destructive-subtle/60 px-1 py-0.5 font-mono text-[9px] text-destructive">
                              SLA!
                            </span>
                          ) : hasSlaWarning ? (
                            <span className="rounded border border-warning/40 bg-warning-subtle/60 px-1 py-0.5 font-mono text-[9px] text-warning">
                              SLA
                            </span>
                          ) : null}
                          {conv.tags
                            .filter((tag) => !tag.startsWith('sla:'))
                            .slice(0, 1)
                            .map((tag) => (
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
                </div>
              )
            })}
            {bottomSpacerPx > 0 ? (
              <div style={{ height: bottomSpacerPx }} aria-hidden="true" />
            ) : null}
          </>
        )}
      </div>

      {selectedConversationIds.length > 0 ? (
        <section
          aria-label={t`Bulk actions`}
          className="border-t border-border/90 bg-card px-3 py-2.5 space-y-2 shadow-overlay"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">
              <Plural
                value={selectedConversationIds.length}
                one="# selected"
                other="# selected"
                comment="Count of selected conversations in bulk action bar"
              />
            </span>
            <button
              type="button"
              onClick={clearConversationSelection}
              className="cursor-pointer type-micro text-subtle-foreground hover:text-foreground"
            >
              <Trans comment="Button clearing selected conversations">Clear</Trans>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Select
              aria-label={t`Bulk set status`}
              value=""
              disabled={bulkMutation.isPending}
              onChange={(e) => {
                if (!e.target.value) return
                bulkMutation.mutate({
                  conversationIds: selectedConversationIds,
                  status: e.target.value as ConversationStatus
                })
              }}
            >
              <option value="">
                {t({
                  message: 'Status...',
                  comment: 'Placeholder option for bulk status select'
                })}
              </option>
              {CONVERSATION_STATUS_VALUES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t`Bulk set priority`}
              value=""
              disabled={bulkMutation.isPending}
              onChange={(e) => {
                if (!e.target.value) return
                bulkMutation.mutate({
                  conversationIds: selectedConversationIds,
                  priority: e.target.value as ConversationPriority
                })
              }}
            >
              <option value="">
                {t({
                  message: 'Priority...',
                  comment: 'Placeholder option for bulk priority select'
                })}
              </option>
              {CONVERSATION_PRIORITY_VALUES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t`Bulk assign agent`}
              value=""
              disabled={bulkMutation.isPending}
              onChange={(e) => {
                if (!e.target.value) return
                bulkMutation.mutate({
                  conversationIds: selectedConversationIds,
                  assigneeId: e.target.value === '__unassign__' ? null : e.target.value
                })
              }}
            >
              <option value="">
                {t({
                  message: 'Assign...',
                  comment: 'Placeholder option for bulk assign select'
                })}
              </option>
              <option value="__unassign__">
                {t({
                  message: 'Unassigned',
                  comment: 'Option to clear assignee on selected conversations'
                })}
              </option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t`Bulk add label`}
              value=""
              disabled={bulkMutation.isPending}
              onChange={(e) => {
                if (!e.target.value) return
                bulkMutation.mutate({
                  conversationIds: selectedConversationIds,
                  addLabels: [e.target.value]
                })
              }}
            >
              <option value="">{t`Add label...`}</option>
              {labels.map((l) => (
                <option key={l.id} value={l.slug}>
                  {l.title}
                </option>
              ))}
            </Select>
          </div>
        </section>
      ) : null}

      <FilterBuilderDialog
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        workspaceId={workspaceId}
        members={members}
        teams={teams}
        labels={labels}
      />
    </section>
  )
}
