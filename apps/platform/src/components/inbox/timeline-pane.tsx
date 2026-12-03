import {
  CONVERSATION_PRIORITY_VALUES,
  type ConversationPriority,
  type ConversationStatus,
  type ConversationSummaryDto,
  type TimelineEventDto,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import {
  CheckCircle2,
  Clock,
  Eye,
  Inbox,
  Mail,
  PanelRight,
  Paperclip,
  RotateCcw,
  UserPlus
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { TiptapComposer } from '@/components/composer/tiptap-composer'
import {
  AiTraceDetails,
  CitationList,
  ToolApprovalCard
} from '@/components/inbox/ai-timeline-items'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useInboxStore } from '@/stores/inbox-store'

interface TimelinePaneProps {
  workspaceId: string
  conversation: ConversationSummaryDto | null
  events: TimelineEventDto[]
  members: WorkspaceMemberSummaryDto[]
  currentUserId: string
  isLoading: boolean
  isSending: boolean
  onSendMessage: (input: {
    bodyMarkdown: string
    visibility: 'public' | 'internal'
    attachmentIds: string[]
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

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function TimelinePane({
  workspaceId,
  conversation,
  events,
  members,
  currentUserId,
  isLoading,
  isSending,
  onSendMessage,
  onUpdateConversation,
  onTypingChange
}: TimelinePaneProps) {
  const {
    isInspectorOpen,
    isAssignMenuOpen,
    isSnoozeMenuOpen,
    presenceByConversation,
    toggleInspector,
    setAssignMenuOpen,
    setSnoozeMenuOpen
  } = useInboxStore()

  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (scrollRef.current && (conversation?.id || events.length > 0)) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [events.length, conversation?.id])

  if (!conversation) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-background p-6 text-center">
        <Inbox className="mb-2 h-8 w-8 text-subtle-foreground" />
        <p className="text-sm font-medium text-muted-foreground">Select a conversation</p>
        <p className="mt-1 max-w-xs text-xs text-subtle-foreground">
          Use <kbd className="rounded border border-border px-1 font-mono">J</kbd> /{' '}
          <kbd className="rounded border border-border px-1 font-mono">K</kbd> to navigate threads
          or <kbd className="rounded border border-border px-1 font-mono">Cmd+K</kbd> for quick
          actions.
        </p>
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

  function snoozeForHours(hours: number) {
    const until = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString()
    onUpdateConversation({ status: 'snoozed', snoozedUntil: until })
    setSnoozeMenuOpen(false)
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-background">
      {/* Precision Conversation Toolbar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
        <div className="min-w-0 flex items-center gap-2">
          <h2 className="truncate text-xs font-semibold">
            {conversation.subject ?? conversation.contactName ?? 'Conversation'}
          </h2>
          <Badge
            tone={
              conversation.status === 'resolved'
                ? 'success'
                : conversation.status === 'snoozed'
                  ? 'warning'
                  : conversation.status === 'pending_ai'
                    ? 'info'
                    : 'neutral'
            }
          >
            {conversation.status}
          </Badge>
          {conversation.channel === 'email' ? (
            <Badge tone="accent" className="gap-1">
              <Mail className="h-2.5 w-2.5" />
              email
            </Badge>
          ) : null}
          {otherViewers.length > 0 ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 type-micro text-muted-foreground"
              title={otherViewers.map((v) => v.name).join(', ')}
            >
              <Eye className="h-3 w-3 text-primary-text" />
              {otherViewers.map((v) => v.name.split(' ')[0]).join(', ')} viewing
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Priority Selector */}
          <select
            aria-label="Conversation priority"
            value={conversation.priority}
            onChange={(e) =>
              onUpdateConversation({ priority: e.target.value as ConversationPriority })
            }
            className="h-7 rounded-md border border-border bg-muted px-2 type-caption font-medium text-foreground focus:outline-none"
          >
            {CONVERSATION_PRIORITY_VALUES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          {/* Assignee Menu */}
          <div className="relative">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAssignMenuOpen(!isAssignMenuOpen)}
              className="h-7 gap-1 px-2 type-caption"
              title="Assign (A)"
            >
              <UserPlus className="h-3 w-3" />
              {conversation.assigneeName ?? 'Assign'}
            </Button>
            {isAssignMenuOpen ? (
              <div className="absolute right-0 top-8 z-30 w-48 rounded-md border border-border bg-popover p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateConversation({ assigneeId: null })
                    setAssignMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-accent"
                >
                  Unassigned
                </button>
                {members.map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => {
                      onUpdateConversation({ assigneeId: m.userId })
                      setAssignMenuOpen(false)
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                  >
                    <span className="truncate">{m.name}</span>
                    {conversation.assigneeId === m.userId ? (
                      <span className="type-micro text-primary-text">Assigned</span>
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Snooze Menu */}
          <div className="relative">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSnoozeMenuOpen(!isSnoozeMenuOpen)}
              className="h-7 gap-1 px-2 type-caption"
              title="Snooze (H)"
            >
              <Clock className="h-3 w-3" />
              Snooze
            </Button>
            {isSnoozeMenuOpen ? (
              <div className="absolute right-0 top-8 z-30 w-40 rounded-md border border-border bg-popover p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => snoozeForHours(1)}
                  className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                >
                  In 1 hour
                </button>
                <button
                  type="button"
                  onClick={() => snoozeForHours(4)}
                  className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                >
                  In 4 hours
                </button>
                <button
                  type="button"
                  onClick={() => snoozeForHours(24)}
                  className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-accent"
                >
                  Tomorrow
                </button>
              </div>
            ) : null}
          </div>

          {/* Resolve / Reopen */}
          {conversation.status === 'resolved' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onUpdateConversation({ status: 'open', snoozedUntil: null })}
              className="h-7 gap-1 px-2 type-caption"
            >
              <RotateCcw className="h-3 w-3" />
              Reopen
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => onUpdateConversation({ status: 'resolved', snoozedUntil: null })}
              className="h-7 gap-1 px-2 type-caption"
              title="Resolve (E)"
            >
              <CheckCircle2 className="h-3 w-3" />
              Resolve
            </Button>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={toggleInspector}
            aria-label="Toggle customer context inspector"
            title="Toggle Inspector (Cmd/Ctrl+.)"
            className={`h-7 w-7 p-0 ${isInspectorOpen ? 'bg-accent' : ''}`}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* Chronological Timeline */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {isLoading ? (
          <p className="text-center text-xs text-subtle-foreground">Loading timeline...</p>
        ) : events.length === 0 ? (
          <p className="text-center text-xs text-subtle-foreground">No timeline events yet.</p>
        ) : (
          events.map((evt) => {
            if (evt.eventType === 'ai_trace') {
              return <AiTraceDetails key={evt.id} event={evt} />
            }

            if (evt.eventType === 'tool_approval_request') {
              const approvalId =
                typeof evt.channelMeta?.approvalId === 'string' ? evt.channelMeta.approvalId : ''
              return (
                <ToolApprovalCard
                  key={evt.id}
                  workspaceId={workspaceId}
                  event={evt}
                  isResolved={resolvedApprovalIds.has(approvalId)}
                />
              )
            }

            if (evt.eventType === 'tool_approval_resolution') {
              return (
                <div
                  key={evt.id}
                  className="flex items-center justify-center gap-2 py-1 type-caption text-subtle-foreground"
                  data-testid="mcp-approval-resolution"
                >
                  <span className="h-px flex-1 bg-border" />
                  <span>
                    {evt.bodyMarkdown} ·{' '}
                    <span className="font-mono">{formatTimestamp(evt.createdAt)}</span>
                  </span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              )
            }

            if (evt.eventType === 'status_change' || evt.eventType === 'assignment') {
              return (
                <div
                  key={evt.id}
                  className="flex items-center justify-center gap-2 py-1 type-caption text-subtle-foreground"
                >
                  <span className="h-px flex-1 bg-border" />
                  <span>
                    {evt.actorName ?? 'System'}: {evt.bodyMarkdown} ·{' '}
                    <span className="font-mono">{formatTimestamp(evt.createdAt)}</span>
                  </span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              )
            }

            const isContact = evt.actorType === 'contact'
            const isInternal = evt.visibility === 'internal'

            return (
              <div
                key={evt.id}
                className={`flex flex-col ${isContact ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[78%] rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                    isInternal
                      ? 'border-warning/40 bg-warning-subtle text-foreground'
                      : isContact
                        ? 'border-border bg-card text-foreground'
                        : 'border-primary/30 bg-primary-subtle text-foreground'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 type-micro text-subtle-foreground">
                    <span className="font-semibold text-muted-foreground">
                      {evt.actorName ?? (isContact ? 'Visitor' : 'Agent')}
                    </span>
                    {isInternal ? <Badge tone="warning">Internal Note</Badge> : null}
                    {evt.channelMeta?.channel === 'email' ? (
                      <span className="inline-flex items-center gap-1 font-mono type-micro text-subtle-foreground">
                        <Mail className="h-2.5 w-2.5" />
                        Email
                      </span>
                    ) : null}
                    <span className="font-mono tabular-nums">{formatTimestamp(evt.createdAt)}</span>
                  </div>

                  {typeof evt.channelMeta?.subject === 'string' && evt.channelMeta.subject ? (
                    <p className="mb-1 type-caption font-medium text-muted-foreground">
                      Subject: {evt.channelMeta.subject}
                    </p>
                  ) : null}

                  <p className="whitespace-pre-wrap wrap-break-word">{evt.bodyMarkdown}</p>

                  {evt.actorType === 'ai_agent' && Array.isArray(evt.channelMeta?.citations) ? (
                    <CitationList citations={evt.channelMeta.citations as never} />
                  ) : null}

                  {evt.attachments.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {evt.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/attachments/${encodeURIComponent(att.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 type-caption text-muted-foreground hover:text-foreground"
                        >
                          <Paperclip className="h-3 w-3" />
                          {att.filename}
                        </a>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })
        )}

        {typers.length > 0 ? (
          <p className="type-caption italic text-subtle-foreground">
            {typers.map((t) => t.name).join(', ')} typing...
          </p>
        ) : null}
      </div>

      {/* Tiptap Rich Composer */}
      <TiptapComposer
        workspaceId={workspaceId}
        conversationId={conversation.id}
        channel={conversation.channel}
        defaultSubject={conversation.subject}
        isSending={isSending}
        onSend={onSendMessage}
        onTypingChange={onTypingChange}
      />
    </main>
  )
}
