import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_PRIORITY_VALUES,
  type ConversationPriority,
  type ConversationStatus,
  type ConversationSummaryDto,
  type InboxView,
  safeHref,
  type TimelineEventDto,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Eye,
  Flag,
  Inbox,
  Languages,
  Mail,
  PanelRight,
  Paperclip,
  Reply,
  RotateCcw,
  Sparkles,
  StickyNote,
  UserPlus
} from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { TiptapComposer } from '@/components/composer/tiptap-composer'
import {
  AiTraceDetails,
  CitationList,
  ToolApprovalCard
} from '@/components/inbox/ai-timeline-items'
import { IssueLinkPopover } from '@/components/inbox/issue-link-popover'
import { MarkdownContent } from '@/components/inbox/markdown-content'
import { SlaHeaderPill } from '@/components/inbox/sla-indicator'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { MenuItem, MenuLabel, MenuSeparator, PopoverMenu } from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  assignConversationToAi,
  buildApiUrl,
  fetchAiAgents,
  sendConversationTranscript,
  translateTextApi
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

interface TimelinePaneProps {
  workspaceId: string
  activeView: InboxView
  conversation: ConversationSummaryDto | null
  contactLocale?: string | undefined
  events: TimelineEventDto[]
  members: WorkspaceMemberSummaryDto[]
  currentUserId: string
  isLoading: boolean
  isSending: boolean
  onSendMessage: (input: {
    bodyMarkdown: string
    visibility: 'public' | 'internal'
    attachmentIds: string[]
    replyToEventId?: string
    resolveAfterSend?: boolean
    emailSubject?: string
    emailCc?: string[]
    emailBcc?: string[]
  }) => Promise<void>
  onUpdateConversation: (input: {
    status?: ConversationStatus
    priority?: ConversationPriority
    assigneeId?: string | null
    snoozedUntil?: string | null
  }) => void
  onTypingChange: (isTyping: boolean) => void
}

const STATUS_BADGE_MAP: Record<
  ConversationStatus,
  { label: MessageDescriptor; tone: 'neutral' | 'success' | 'warning' | 'info' }
> = {
  open: {
    label: msg({ message: 'Open', comment: 'Conversation status badge: currently active' }),
    tone: 'neutral'
  },
  pending_ai: {
    label: msg({
      message: 'Pending AI',
      comment: 'Conversation status badge: handled by AI assistant'
    }),
    tone: 'info'
  },
  snoozed: {
    label: msg({
      message: 'Snoozed',
      comment: 'Conversation status badge: temporarily paused'
    }),
    tone: 'warning'
  },
  resolved: {
    label: msg({ message: 'Resolved', comment: 'Conversation status badge: closed/completed' }),
    tone: 'success'
  },
  over_quota: {
    label: msg({
      message: 'Over quota',
      comment: 'Conversation status badge: workspace message quota exceeded'
    }),
    tone: 'warning'
  }
}

const PRIORITY_DOT_MAP: Record<ConversationPriority, string> = {
  urgent: 'bg-destructive',
  high: 'bg-warning',
  normal: 'bg-info',
  low: 'bg-subtle-foreground'
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function formatDayLabel(iso: string, labels: { today: string; yesterday: string }): string {
  const date = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)

  if (date.toDateString() === today.toDateString()) return labels.today
  if (date.toDateString() === yesterday.toDateString()) return labels.yesterday
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

export function TimelinePane({
  workspaceId,
  activeView,
  conversation,
  contactLocale = 'en',
  events,
  members,
  currentUserId,
  isLoading,
  isSending,
  onSendMessage,
  onUpdateConversation,
  onTypingChange
}: TimelinePaneProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const {
    isInspectorOpen,
    isAssignMenuOpen,
    isSnoozeMenuOpen,
    presenceByConversation,
    toggleInspector,
    setAssignMenuOpen,
    setSnoozeMenuOpen
  } = useInboxStore()
  const [priorityMenuOpen, setPriorityMenuOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [transcriptEmail, setTranscriptEmail] = useState('')
  const [includeInternalNotes, setIncludeInternalNotes] = useState(false)
  const [isSendingTranscript, setIsSendingTranscript] = useState(false)
  const [replyToEventId, setReplyToEventId] = useState<string | null>(null)
  const [showOriginalMap, setShowOriginalMap] = useState<Record<string, boolean>>({})
  const [localTranslations, setLocalTranslations] = useState<Record<string, string>>({})
  const agentLocale =
    typeof navigator !== 'undefined' ? navigator.language.split('-')[0] || 'en' : 'en'

  const aiAgentsQuery = useQuery({
    queryKey: ['ai-agents', workspaceId],
    queryFn: () => fetchAiAgents(workspaceId),
    enabled: Boolean(workspaceId)
  })

  const assignAiMutation = useMutation({
    mutationFn: (aiAgentId: string) =>
      assignConversationToAi({
        workspaceId,
        conversationId: conversation?.id ?? '',
        aiAgentId
      }),
    onSuccess: async () => {
      setAssignMenuOpen(false)
      toast.success(t`Assigned to AI assistant`)
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['conversation', workspaceId, conversation?.id]
        }),
        queryClient.invalidateQueries({ queryKey: ['conversations', workspaceId] })
      ])
    },
    onError: (err) => toast.error(t`Could not assign to AI assistant`, err.message)
  })

  const translateMutation = useMutation({
    mutationFn: (timelineEventId: string) =>
      translateTextApi({
        workspaceId,
        timelineEventId,
        targetLocale: agentLocale
      }),
    onSuccess: (res, timelineEventId) => {
      setLocalTranslations((prev) => ({ ...prev, [timelineEventId]: res.translatedText }))
      setShowOriginalMap((prev) => ({ ...prev, [timelineEventId]: false }))
    },
    onError: (err) => toast.error(t`Translation failed`, err.message)
  })

  const scrollRef = useRef<HTMLDivElement | null>(null)

  const activeConversationId = conversation?.id
  useEffect(() => {
    if (activeConversationId) setReplyToEventId(null)
  }, [activeConversationId])

  useEffect(() => {
    if (scrollRef.current && (conversation?.id || events.length > 0)) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [events.length, conversation?.id])

  if (!conversation) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center bg-background p-8">
        <EmptyState
          icon={<Inbox className="h-5 w-5" />}
          title={t`Select a conversation`}
          description={
            <Trans>
              Use{' '}
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro">
                J
              </kbd>{' '}
              /{' '}
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro">
                K
              </kbd>{' '}
              to step through threads or{' '}
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono type-micro">
                ⌘K
              </kbd>{' '}
              for quick commands.
            </Trans>
          }
          className="max-w-sm border-border/60 bg-card/40"
        />
      </main>
    )
  }

  const presence = presenceByConversation[conversation.id]
  const otherViewers = (presence?.viewers ?? []).filter((v) => v.userId !== currentUserId)
  const typers = (presence?.typers ?? []).filter((t) => t.userId !== currentUserId)
  const resolvedApprovalIds = new Set(
    events
      .filter((event) => event.eventType === 'tool_approval_resolution')
      .map((event) => event.channelMeta?.approvalId)
      .filter((value): value is string => typeof value === 'string')
  )

  const statusMeta = STATUS_BADGE_MAP[conversation.status]
  const contactDisplayName =
    conversation.contactName ??
    conversation.contactEmail ??
    t({ message: 'Visitor', comment: 'Fallback display name for anonymous contact' })
  const dayLabels = {
    today: t({ message: 'Today', comment: 'Timeline date divider label' }),
    yesterday: t({ message: 'Yesterday', comment: 'Timeline date divider label' })
  }
  const eventsById = new Map(events.map((event) => [event.id, event]))
  const replyTarget = replyToEventId ? eventsById.get(replyToEventId) : null

  function snoozeForHours(hours: number) {
    const until = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString()
    onUpdateConversation({ status: 'snoozed', snoozedUntil: until })
    setSnoozeMenuOpen(false)
  }

  let previousDayKey = ''

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-background">
      {/* Sticky Precision Conversation Toolbar */}
      <header className="glass-surface flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/80 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to="/inbox/$view/{-$conversationId}"
            params={{ view: activeView, conversationId: undefined }}
            aria-label={t`Back to conversations`}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground md:hidden"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>

          <Avatar name={contactDisplayName} size="sm" />

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-xs font-semibold tracking-tight text-foreground">
                {conversation.subject ?? contactDisplayName}
              </h2>
              <Badge dot pill tone={statusMeta.tone}>
                {t(statusMeta.label)}
              </Badge>
              <SlaHeaderPill conversation={conversation} />
              {conversation.channel === 'email' ? (
                <Badge tone="info" pill className="hidden sm:inline-flex">
                  <Mail className="h-2.5 w-2.5" />
                  <Trans comment="Badge indicating conversation channel is email">Email</Trans>
                </Badge>
              ) : null}
            </div>
            <p className="truncate type-micro text-subtle-foreground">
              {contactDisplayName}
              {conversation.contactEmail && conversation.contactName
                ? ` · ${conversation.contactEmail}`
                : ''}
            </p>
          </div>

          {otherViewers.length > 0 ? (
            <span
              className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary-subtle/70 px-2.5 py-0.5 type-micro text-primary-text"
              title={otherViewers.map((v) => v.name).join(', ')}
            >
              <Eye className="h-3 w-3" />
              <Trans comment="Presence pill showing teammates viewing the conversation">
                {otherViewers.map((v) => v.name.split(' ')[0]).join(', ')} viewing
              </Trans>
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Priority Selector */}
          <PopoverMenu
            open={priorityMenuOpen}
            onOpenChange={setPriorityMenuOpen}
            align="end"
            menuClassName="w-40"
            trigger={
              <Button
                variant="secondary"
                size="xs"
                aria-label={t`Conversation priority`}
                className="gap-1.5 capitalize aria-expanded:border-primary/50 aria-expanded:bg-accent"
              >
                <span
                  className={cn('h-2 w-2 rounded-full', PRIORITY_DOT_MAP[conversation.priority])}
                />
                <span className="hidden sm:inline">{conversation.priority}</span>
                <Flag className="h-3 w-3 sm:hidden" />
                <ChevronDown className="h-3 w-3 text-subtle-foreground" />
              </Button>
            }
          >
            <MenuLabel>
              <Trans comment="Heading for conversation priority dropdown">Priority</Trans>
            </MenuLabel>
            {CONVERSATION_PRIORITY_VALUES.map((priority) => (
              <MenuItem
                key={priority}
                selected={conversation.priority === priority}
                icon={<span className={cn('h-2 w-2 rounded-full', PRIORITY_DOT_MAP[priority])} />}
                rightSlot={
                  conversation.priority === priority ? (
                    <Check className="h-3 w-3 text-primary-text" />
                  ) : null
                }
                onSelect={() => {
                  onUpdateConversation({ priority })
                  setPriorityMenuOpen(false)
                }}
              >
                <span className="capitalize">{priority}</span>
              </MenuItem>
            ))}
          </PopoverMenu>

          {/* Assignee Menu */}
          <PopoverMenu
            open={isAssignMenuOpen}
            onOpenChange={setAssignMenuOpen}
            align="end"
            menuClassName="w-56"
            trigger={
              <Button
                variant="secondary"
                size="xs"
                title={t({
                  message: 'Assign (A)',
                  comment: 'Tooltip for assign agent button with keyboard shortcut A'
                })}
                className="aria-expanded:border-primary/50 aria-expanded:bg-accent"
              >
                <UserPlus className="h-3 w-3" />
                <span className="hidden sm:inline max-w-24 truncate">
                  {conversation.assigneeName ??
                    t({ message: 'Assign', comment: 'Toolbar button to assign conversation' })}
                </span>
              </Button>
            }
          >
            <MenuLabel>
              <Trans>Assign agent</Trans>
            </MenuLabel>
            <MenuItem
              selected={!conversation.assigneeId}
              onSelect={() => {
                onUpdateConversation({ assigneeId: null })
                setAssignMenuOpen(false)
              }}
              rightSlot={
                !conversation.assigneeId ? <Check className="h-3 w-3 text-primary-text" /> : null
              }
            >
              <span className="text-muted-foreground">
                <Trans comment="Menu option clearing conversation assignee">Unassigned</Trans>
              </span>
            </MenuItem>
            <MenuSeparator />
            <div className="max-h-52 overflow-y-auto">
              {members.map((m) => (
                <MenuItem
                  key={m.userId}
                  selected={conversation.assigneeId === m.userId}
                  icon={<Avatar name={m.name} size="xs" />}
                  rightSlot={
                    conversation.assigneeId === m.userId ? (
                      <Check className="h-3 w-3 text-primary-text" />
                    ) : null
                  }
                  onSelect={() => {
                    onUpdateConversation({ assigneeId: m.userId })
                    setAssignMenuOpen(false)
                  }}
                >
                  {m.name}
                </MenuItem>
              ))}
            </div>
            {(aiAgentsQuery.data?.agents ?? []).length > 0 ? (
              <>
                <MenuSeparator />
                <MenuLabel>
                  <Trans>AI Assistants</Trans>
                </MenuLabel>
                {(aiAgentsQuery.data?.agents ?? []).map((agent) => (
                  <MenuItem
                    key={agent.id}
                    icon={<Bot className="h-3.5 w-3.5 text-primary-text" />}
                    onSelect={() => assignAiMutation.mutate(agent.id)}
                  >
                    <span>{agent.name}</span>
                  </MenuItem>
                ))}
              </>
            ) : null}
          </PopoverMenu>

          {/* Snooze Menu */}
          <PopoverMenu
            open={isSnoozeMenuOpen}
            onOpenChange={setSnoozeMenuOpen}
            align="end"
            menuClassName="w-48"
            trigger={
              <Button
                variant="secondary"
                size="xs"
                title={t({
                  message: 'Snooze (H)',
                  comment: 'Tooltip for snooze button with keyboard shortcut H'
                })}
                className="aria-expanded:border-primary/50 aria-expanded:bg-accent"
              >
                <Clock className="h-3 w-3" />
                <span className="hidden sm:inline">
                  <Trans comment="Toolbar button to snooze conversation">Snooze</Trans>
                </span>
              </Button>
            }
          >
            <MenuLabel>
              <Trans>Snooze thread</Trans>
            </MenuLabel>
            <MenuItem onSelect={() => snoozeForHours(1)}>
              <Trans>In 1 hour</Trans>
            </MenuItem>
            <MenuItem onSelect={() => snoozeForHours(4)}>
              <Trans>In 4 hours</Trans>
            </MenuItem>
            <MenuItem onSelect={() => snoozeForHours(24)}>
              <Trans>Tomorrow (24h)</Trans>
            </MenuItem>
            <MenuItem onSelect={() => snoozeForHours(168)}>
              <Trans>Next week</Trans>
            </MenuItem>
          </PopoverMenu>

          <IssueLinkPopover
            workspaceId={workspaceId}
            conversationId={conversation.id}
            conversationSubject={conversation.subject}
            contactDisplayName={contactDisplayName}
            lastEventPreview={conversation.lastEventPreview}
          />

          {/* Resolve / Reopen */}
          {conversation.status === 'resolved' ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onUpdateConversation({ status: 'open', snoozedUntil: null })}
            >
              <RotateCcw className="h-3 w-3" />
              <span>
                <Trans comment="Button reopening a resolved conversation">Reopen</Trans>
              </span>
            </Button>
          ) : (
            <Button
              size="xs"
              onClick={() => onUpdateConversation({ status: 'resolved', snoozedUntil: null })}
              title={t({
                message: 'Resolve (E)',
                comment: 'Tooltip for resolve button with keyboard shortcut E'
              })}
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>
                <Trans comment="Button resolving the current conversation">Resolve</Trans>
              </span>
            </Button>
          )}

          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              setTranscriptEmail(conversation.contactEmail ?? '')
              setTranscriptOpen(true)
            }}
            title={t`Send email transcript`}
          >
            <Mail className="h-3 w-3" />
            <span className="hidden lg:inline">
              <Trans comment="Toolbar button to email conversation transcript">Transcript</Trans>
            </span>
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={toggleInspector}
            aria-label={t`Toggle customer context inspector`}
            title={t`Toggle Inspector (Cmd/Ctrl+.)`}
            className={cn('h-7 w-7 rounded-md', isInspectorOpen && 'bg-accent text-foreground')}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Chronological Timeline */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        <div className="mx-auto flex max-w-3xl flex-col gap-3.5">
          {isLoading ? (
            <div className="space-y-4 py-4">
              <div className="flex items-start gap-2.5">
                <Skeleton className="h-7 w-7 rounded-full" />
                <Skeleton className="h-16 w-72 rounded-2xl" />
              </div>
              <div className="flex items-start justify-end gap-2.5">
                <Skeleton className="h-20 w-80 rounded-2xl" />
                <Skeleton className="h-7 w-7 rounded-full" />
              </div>
              <div className="flex items-start gap-2.5">
                <Skeleton className="h-7 w-7 rounded-full" />
                <Skeleton className="h-14 w-60 rounded-2xl" />
              </div>
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              icon={<Inbox className="h-4 w-4" />}
              title={t`No timeline events yet`}
              description={t`Send a reply or internal note below to start the conversation timeline.`}
            />
          ) : (
            events.map((evt) => {
              const dayKey = new Date(evt.createdAt).toDateString()
              const showDayDivider = dayKey !== previousDayKey
              previousDayKey = dayKey

              let node: React.ReactNode = null

              if (evt.eventType === 'ai_trace') {
                node = <AiTraceDetails event={evt} />
              } else if (evt.eventType === 'tool_approval_request') {
                const approvalId =
                  typeof evt.channelMeta?.approvalId === 'string' ? evt.channelMeta.approvalId : ''
                node = (
                  <ToolApprovalCard
                    workspaceId={workspaceId}
                    event={evt}
                    isResolved={resolvedApprovalIds.has(approvalId)}
                  />
                )
              } else if (evt.eventType === 'tool_approval_resolution') {
                node = (
                  <div
                    className="flex items-center justify-center gap-3 py-1 type-caption text-subtle-foreground"
                    data-testid="mcp-approval-resolution"
                  >
                    <span className="h-px flex-1 bg-border/70" />
                    <span className="rounded-full border border-border/80 bg-card px-2.5 py-0.5 type-micro">
                      {evt.bodyMarkdown} ·{' '}
                      <span className="font-mono">{formatTimestamp(evt.createdAt)}</span>
                    </span>
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                )
              } else if (evt.eventType === 'status_change' || evt.eventType === 'assignment') {
                node = (
                  <div className="flex items-center justify-center gap-3 py-1 type-caption text-subtle-foreground">
                    <span className="h-px flex-1 bg-border/70" />
                    <span className="rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 type-micro">
                      {evt.actorName ??
                        t({ message: 'System', comment: 'Actor label for automated system event' })}
                      : {evt.bodyMarkdown} ·{' '}
                      <span className="font-mono">{formatTimestamp(evt.createdAt)}</span>
                    </span>
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                )
              } else if (evt.eventType === 'sla_warning' || evt.eventType === 'sla_breach') {
                const isBreach = evt.eventType === 'sla_breach'
                node = (
                  <div className="flex items-center justify-center gap-3 py-1 type-caption">
                    <span className="h-px flex-1 bg-border/70" />
                    <span
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 type-micro font-medium',
                        isBreach
                          ? 'border-destructive/40 bg-destructive-subtle/60 text-destructive'
                          : 'border-warning/40 bg-warning-subtle/60 text-warning'
                      )}
                    >
                      {isBreach ? (
                        <Trans comment="Label for breached SLA timeline event">SLA Breached</Trans>
                      ) : (
                        <Trans comment="Label for SLA warning timeline event">SLA Warning</Trans>
                      )}
                      : {evt.bodyMarkdown} ·{' '}
                      <span className="font-mono">{formatTimestamp(evt.createdAt)}</span>
                    </span>
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                )
              } else if (evt.eventType === 'issue_link') {
                const issueUrl =
                  typeof evt.channelMeta?.externalUrl === 'string'
                    ? safeHref(evt.channelMeta.externalUrl)
                    : null
                node = (
                  <div className="flex items-center justify-center gap-3 py-1 type-caption text-subtle-foreground">
                    <span className="h-px flex-1 bg-border/70" />
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-2.5 py-0.5 type-micro">
                      <span>{evt.bodyMarkdown}</span>
                      {issueUrl ? (
                        <a
                          href={issueUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-primary-text underline"
                        >
                          <Trans comment="Link to open a linked GitHub or Linear issue">
                            Open issue
                          </Trans>
                        </a>
                      ) : null}
                      <span className="font-mono">· {formatTimestamp(evt.createdAt)}</span>
                    </span>
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                )
              } else {
                const isContact = evt.actorType === 'contact'
                const isAi = evt.actorType === 'ai_agent'
                const isInternal = evt.visibility === 'internal'
                const authorName =
                  evt.actorName ??
                  (isContact
                    ? t({ message: 'Visitor', comment: 'Fallback name for contact message author' })
                    : isAi
                      ? 'Subiza AI'
                      : t({ message: 'Agent', comment: 'Fallback name for human agent author' }))

                node = (
                  <div
                    className={cn(
                      'flex items-end gap-2.5',
                      isContact ? 'flex-row' : 'flex-row-reverse'
                    )}
                  >
                    <Avatar
                      name={authorName}
                      size="sm"
                      tone={isAi ? 'gold' : isContact ? 'neutral' : 'gold'}
                      icon={isAi ? <Sparkles className="h-3.5 w-3.5" /> : undefined}
                      className="mb-0.5"
                    />

                    <div
                      className={cn(
                        'max-w-[78%] rounded-2xl border px-4 py-3 text-xs leading-relaxed surface-elevated',
                        isInternal
                          ? 'rounded-br-sm border-warning/40 bg-warning-subtle/55 text-foreground'
                          : isContact
                            ? 'rounded-bl-sm border-border/80 bg-card text-foreground'
                            : 'rounded-br-sm border-primary/25 bg-primary-subtle/75 text-foreground'
                      )}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 type-micro text-subtle-foreground">
                        <span className="font-semibold text-foreground/85">{authorName}</span>
                        {isAi ? (
                          <Badge tone="accent" pill>
                            AI
                          </Badge>
                        ) : null}
                        {isInternal ? (
                          <Badge tone="warning" pill>
                            <StickyNote className="h-2.5 w-2.5" />
                            <Trans comment="Badge on internal agent-only note">Internal Note</Trans>
                          </Badge>
                        ) : null}
                        {evt.channelMeta?.channel === 'email' ? (
                          <span className="inline-flex items-center gap-1 font-mono type-micro text-subtle-foreground">
                            <Mail className="h-2.5 w-2.5" />
                            <Trans comment="Label indicating message was sent over email">
                              Email
                            </Trans>
                          </span>
                        ) : null}
                        {!isContact && !isInternal && evt.deliveryStatus ? (
                          <span
                            className={cn(
                              'font-mono type-micro',
                              evt.deliveryStatus === 'failed'
                                ? 'text-destructive'
                                : evt.deliveryStatus === 'read'
                                  ? 'text-primary-text'
                                  : 'text-subtle-foreground'
                            )}
                          >
                            {evt.deliveryStatus === 'read' ? (
                              <Trans comment="Message delivery status: read by recipient">
                                Read
                              </Trans>
                            ) : evt.deliveryStatus === 'delivered' ? (
                              <Trans comment="Message delivery status: delivered">Delivered</Trans>
                            ) : evt.deliveryStatus === 'failed' ? (
                              <Trans comment="Message delivery status: failed to send">
                                Failed
                              </Trans>
                            ) : (
                              <Trans comment="Message delivery status: sent">Sent</Trans>
                            )}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setReplyToEventId(evt.id)}
                          aria-label={t`Reply with quote`}
                          className="cursor-pointer rounded p-0.5 text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
                        >
                          <Reply className="h-3 w-3" />
                        </button>
                        {isContact && evt.bodyMarkdown.trim().length > 0 ? (
                          <button
                            type="button"
                            onClick={() => translateMutation.mutate(evt.id)}
                            aria-label={t`Translate message`}
                            title={t({
                              message: `Translate to ${agentLocale}`,
                              comment: 'Tooltip showing target language code for translation'
                            })}
                            className="cursor-pointer rounded p-0.5 text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
                          >
                            <Languages className="h-3 w-3" />
                          </button>
                        ) : null}
                        <span className="ms-auto font-mono tabular-nums">
                          {formatTimestamp(evt.createdAt)}
                        </span>
                      </div>

                      {typeof evt.channelMeta?.subject === 'string' && evt.channelMeta.subject ? (
                        <p className="mb-1.5 rounded-md border border-border/60 bg-background/60 px-2 py-1 type-caption font-medium text-muted-foreground">
                          <Trans comment="Email subject prefix shown above message body">
                            Subject: {evt.channelMeta.subject}
                          </Trans>
                        </p>
                      ) : null}

                      {evt.replyToEventId
                        ? (() => {
                            const quoted = eventsById.get(evt.replyToEventId ?? '')
                            return (
                              <div className="mb-2 rounded-lg border-s-2 border-primary/60 bg-background/65 px-2.5 py-1.5 type-caption text-muted-foreground">
                                <div className="font-medium text-foreground/80">
                                  {quoted?.actorName ?? t`Quoted message`}
                                </div>
                                <div className="truncate">
                                  {quoted?.bodyMarkdown.replace(/\s+/g, ' ').trim() ||
                                    quoted?.attachments[0]?.filename ||
                                    t`Original message unavailable`}
                                </div>
                              </div>
                            )
                          })()
                        : null}

                      {(() => {
                        const translatedText =
                          localTranslations[evt.id] ?? evt.translations?.[agentLocale]
                        const showOriginal = showOriginalMap[evt.id] === true
                        const displayBody =
                          translatedText && !showOriginal ? translatedText : evt.bodyMarkdown
                        return displayBody.trim().length > 0 ? (
                          <div className="space-y-1.5">
                            <MarkdownContent markdown={displayBody} />
                            {translatedText ? (
                              <div className="flex items-center gap-2 type-micro text-subtle-foreground">
                                <span>
                                  {showOriginal ? (
                                    <Trans>Showing original</Trans>
                                  ) : (
                                    <Trans comment="Label indicating message was translated to locale code">
                                      Translated to {agentLocale}
                                    </Trans>
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowOriginalMap((prev) => ({
                                      ...prev,
                                      [evt.id]: !showOriginal
                                    }))
                                  }
                                  className="cursor-pointer font-medium text-primary-text hover:underline"
                                >
                                  {showOriginal ? (
                                    <Trans>View translation</Trans>
                                  ) : (
                                    <Trans>View original</Trans>
                                  )}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : null
                      })()}

                      {isAi && Array.isArray(evt.channelMeta?.citations) ? (
                        <CitationList citations={evt.channelMeta.citations as never} />
                      ) : null}

                      {evt.attachments.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {evt.attachments.map((att) => {
                            const attUrl = buildApiUrl(
                              `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/attachments/${encodeURIComponent(att.id)}`
                            )
                            if (att.mimeType.startsWith('audio/')) {
                              return (
                                <div
                                  key={att.id}
                                  className="flex flex-col gap-1 rounded-xl border border-border/80 bg-background/80 p-2"
                                >
                                  <div className="flex items-center justify-between gap-2 type-micro text-muted-foreground">
                                    <span className="truncate max-w-45">{att.filename}</span>
                                    <a
                                      href={`${attUrl}?download=1`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={t({
                                        message: `Download ${att.filename}`,
                                        comment: 'ARIA label for audio attachment download link'
                                      })}
                                      className="text-muted-foreground hover:text-foreground"
                                    >
                                      <Download className="h-3 w-3" />
                                    </a>
                                  </div>
                                  <audio
                                    controls
                                    preload="metadata"
                                    src={attUrl}
                                    className="h-8 w-56 max-w-full"
                                  >
                                    <track kind="captions" />
                                  </audio>
                                  {evt.transcriptText ? (
                                    <p className="max-w-56 rounded-md bg-muted/60 px-2 py-1 type-micro text-muted-foreground">
                                      <Trans comment="Prefix before audio message transcription">
                                        Transcript: {evt.transcriptText}
                                      </Trans>
                                    </p>
                                  ) : null}
                                </div>
                              )
                            }
                            if (att.mimeType.startsWith('image/')) {
                              return (
                                <a
                                  key={att.id}
                                  href={attUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block overflow-hidden rounded-lg border border-border/80 bg-background/80 transition-opacity hover:opacity-90"
                                >
                                  <img
                                    src={attUrl}
                                    alt={att.filename}
                                    loading="lazy"
                                    className="max-h-48 max-w-65 rounded-lg object-cover"
                                  />
                                </a>
                              )
                            }
                            return (
                              <a
                                key={att.id}
                                href={`${attUrl}?download=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background/80 px-2.5 py-1 type-caption text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                              >
                                <Paperclip className="h-3 w-3" />
                                {att.filename}
                              </a>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>
                  </div>
                )
              }

              return (
                <Fragment key={evt.id}>
                  {showDayDivider ? (
                    <div className="flex items-center justify-center gap-3 py-1">
                      <span className="h-px flex-1 bg-border/60" />
                      <span className="rounded-full border border-border/70 bg-card px-2.5 py-0.5 font-mono type-micro text-subtle-foreground">
                        {formatDayLabel(evt.createdAt, dayLabels)}
                      </span>
                      <span className="h-px flex-1 bg-border/60" />
                    </div>
                  ) : null}
                  {node}
                </Fragment>
              )
            })
          )}

          {typers.length > 0 ? (
            <div className="flex items-center gap-2 px-1 type-caption text-muted-foreground">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:0ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:300ms]" />
              </span>
              <span>
                <Trans comment="Typing indicator showing names of people currently typing">
                  {typers.map((t) => t.name).join(', ')} typing...
                </Trans>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {/* Tiptap Rich Composer */}
      <TiptapComposer
        workspaceId={workspaceId}
        conversationId={conversation.id}
        channel={conversation.channel}
        contactLocale={contactLocale}
        defaultSubject={conversation.subject}
        members={members}
        liquidContext={{
          contactName: conversation.contactName,
          contactEmail: conversation.contactEmail,
          conversationSubject: conversation.subject,
          agentName: members.find((m) => m.userId === currentUserId)?.name ?? ''
        }}
        replyTo={
          replyTarget
            ? {
                id: replyTarget.id,
                author:
                  replyTarget.actorName ??
                  t({ message: 'Message', comment: 'Fallback author label for quoted message' }),
                excerpt:
                  replyTarget.bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 120) ||
                  (replyTarget.attachments[0]?.filename ??
                    t({
                      message: 'Attachment',
                      comment: 'Fallback excerpt for quoted attachment-only message'
                    }))
              }
            : null
        }
        onClearReply={() => setReplyToEventId(null)}
        isSending={isSending}
        onSend={async (input) => {
          await onSendMessage(input)
          setReplyToEventId(null)
        }}
        onTypingChange={onTypingChange}
      />

      <Dialog
        open={transcriptOpen}
        onClose={() => setTranscriptOpen(false)}
        title={t`Send Conversation Transcript`}
        description={t`Email a formatted transcript of this conversation.`}
        maxWidth="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!transcriptEmail.trim()) return
            setIsSendingTranscript(true)
            void sendConversationTranscript(workspaceId, conversation.id, {
              recipientEmail: transcriptEmail.trim(),
              includeInternalNotes
            })
              .then(() => {
                toast.success(t`Transcript sent`, transcriptEmail.trim())
                setTranscriptOpen(false)
              })
              .catch((err) => {
                toast.error(
                  t`Failed to send transcript`,
                  err instanceof Error ? err.message : t`Request failed`
                )
              })
              .finally(() => setIsSendingTranscript(false))
          }}
          className="space-y-4 text-xs"
        >
          <div className="space-y-1.5">
            <Label htmlFor="transcript-recipient">
              <Trans>Recipient Email</Trans>
            </Label>
            <Input
              id="transcript-recipient"
              type="email"
              value={transcriptEmail}
              onChange={(e) => setTranscriptEmail(e.target.value)}
              placeholder="customer@example.com"
              required
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2">
            <label htmlFor="transcript-internal-notes" className="cursor-pointer">
              <Trans>Include internal notes</Trans>
            </label>
            <Switch
              id="transcript-internal-notes"
              checked={includeInternalNotes}
              onCheckedChange={setIncludeInternalNotes}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setTranscriptOpen(false)}
            >
              <Trans comment="Button canceling transcript email dialog">Cancel</Trans>
            </Button>
            <Button type="submit" size="sm" disabled={isSendingTranscript}>
              {isSendingTranscript ? (
                <Trans comment="Button label while emailing transcript">Sending...</Trans>
              ) : (
                <Trans>Send Transcript</Trans>
              )}
            </Button>
          </div>
        </form>
      </Dialog>
    </main>
  )
}
