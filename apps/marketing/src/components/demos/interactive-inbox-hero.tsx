import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Command,
  FileText,
  GitPullRequest,
  Hash,
  Inbox,
  Mail,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CommandPalettePreview } from '@/components/demos/command-palette-preview'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  HERO_DEMO_THREADS,
  HERO_INBOX_VIEWS,
  type HeroDemoMessage,
  type HeroDemoThread
} from '@/content/demos'
import { cn } from '@/lib/utils'
import { useModalStore } from '@/stores/modal-store'

type McpDecision = 'pending' | 'approved' | 'rejected'

function ChannelBadge({ channel }: { channel: HeroDemoThread['channel'] }) {
  if (channel === 'widget') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-primary-subtle px-1.5 py-0.5 font-mono type-micro text-primary-text">
        <MessageSquare className="h-2.5 w-2.5" />
        Widget
      </span>
    )
  }
  if (channel === 'email') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-info-subtle px-1.5 py-0.5 font-mono type-micro text-info">
        <Mail className="h-2.5 w-2.5" />
        Email
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-success-subtle px-1.5 py-0.5 font-mono type-micro text-success">
      <Hash className="h-2.5 w-2.5" />
      Slack
    </span>
  )
}

export function InteractiveInboxHero() {
  const isContactModalOpen = useModalStore((state) => state.isOpen)
  const [selectedView, setSelectedView] = useState<'all' | 'pending_ai' | 'my_inbox' | 'resolved'>(
    'all'
  )
  const [selectedThreadId, setSelectedThreadId] = useState<string>('conv_mcp_refund')
  const [mcpDecision, setMcpDecision] = useState<McpDecision>('pending')
  const [refundAmount, setRefundAmount] = useState<number>(48)
  const [editingArgs, setEditingArgs] = useState(false)
  const [traceExpanded, setTraceExpanded] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [draftReply, setDraftReply] = useState('')
  const [customReplies, setCustomReplies] = useState<
    Record<string, ReadonlyArray<HeroDemoMessage>>
  >({})
  const [statusAnnouncement, setStatusAnnouncement] = useState('')

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isContactModalOpen) return
      const target = event.target as HTMLElement | null
      const isInputFocused =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (isInputFocused && !paletteOpen) return
        event.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isContactModalOpen, paletteOpen])

  const visibleThreads = useMemo(() => {
    if (selectedView === 'all') return HERO_DEMO_THREADS
    return HERO_DEMO_THREADS.filter((thread) => thread.view === selectedView)
  }, [selectedView])

  const activeThread = useMemo(() => {
    return (
      HERO_DEMO_THREADS.find((thread) => thread.id === selectedThreadId) ?? HERO_DEMO_THREADS[0]
    )
  }, [selectedThreadId])

  if (!activeThread) return null

  const activeThreadId = activeThread.id
  const extraMessages = customReplies[activeThreadId] ?? []
  const isMcpThread = activeThreadId === 'conv_mcp_refund'
  const maxAllowed = activeThread.mcpApproval?.maxAllowedUsd ?? 100
  const isAmountValid =
    Number.isFinite(refundAmount) && refundAmount > 0 && refundAmount <= maxAllowed

  function handleApproveMcp() {
    if (!isAmountValid) return
    setMcpDecision('approved')
    setEditingArgs(false)
    setStatusAnnouncement(
      `MCP tool stripe.create_refund approved for $${refundAmount.toFixed(2)}. Customer reply dispatched.`
    )
  }

  function handleRejectMcp() {
    setMcpDecision('rejected')
    setEditingArgs(false)
    setStatusAnnouncement('MCP tool execution rejected. Conversation assigned to human review.')
  }

  function handleResetDemo() {
    setMcpDecision('pending')
    setRefundAmount(48)
    setEditingArgs(false)
    setCustomReplies({})
    setStatusAnnouncement('Interactive inbox demo reset.')
  }

  function handleSendQuickReply() {
    const trimmed = draftReply.trim()
    if (!trimmed) return
    const nextMessage: HeroDemoMessage = {
      id: `custom-${Date.now()}`,
      sender: 'agent',
      author: 'You (Preview Agent)',
      timestamp: 'Just now',
      body: trimmed
    }
    setCustomReplies((prev) => ({
      ...prev,
      [activeThreadId]: [...(prev[activeThreadId] ?? []), nextMessage]
    }))
    setDraftReply('')
    setStatusAnnouncement('Preview reply appended to timeline.')
  }

  const effectiveStatusLabel =
    isMcpThread && mcpDecision === 'approved'
      ? 'Resolved via MCP'
      : isMcpThread && mcpDecision === 'rejected'
        ? 'Escalated to Agent'
        : activeThread.statusLabel

  return (
    <div className="relative mx-auto mt-10 max-w-6xl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-6 -top-8 h-40 rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-overlay">
        {/* Window Chrome Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
              <span className="h-2.5 w-2.5 rounded-full bg-border" />
            </div>
            <span className="font-mono type-caption text-muted-foreground">
              platform.example.com / inbox
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 font-mono type-caption text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <Command className="h-3 w-3 text-primary-text" />
              <span>Command Palette</span>
              <kbd className="rounded bg-muted px-1 py-0.5 type-micro">⌘K</kbd>
            </button>

            {mcpDecision !== 'pending' || Object.keys(customReplies).length > 0 ? (
              <button
                type="button"
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 font-mono type-caption text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            ) : null}
          </div>
        </div>

        {/* Mobile / Tablet Thread Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border bg-muted/20 p-2 lg:hidden">
          {HERO_DEMO_THREADS.map((thread) => {
            const isSelected = thread.id === activeThread.id
            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => setSelectedThreadId(thread.id)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  isSelected
                    ? 'border-primary/40 bg-primary-subtle text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                )}
              >
                <span className="truncate max-w-36">{thread.contactName}</span>
                <ChannelBadge channel={thread.channel} />
              </button>
            )
          })}
        </div>

        {/* 3-Pane + Context Inspector Grid */}
        <div className="relative grid grid-cols-1 lg:grid-cols-[185px_250px_1fr] xl:grid-cols-[185px_250px_1fr_235px] min-h-[450px]">
          {/* Pane 1: Workspace Rail */}
          <aside className="hidden border-r border-border bg-muted/20 p-3 lg:flex lg:flex-col lg:justify-between">
            <div>
              <div className="mb-3 flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary text-[10px] font-bold text-primary-foreground">
                    A
                  </span>
                  <span className="truncate text-xs font-semibold text-foreground">Acme Cloud</span>
                </div>
                <span className="font-mono type-micro text-success">WS</span>
              </div>

              <p className="mb-1.5 px-2 font-mono type-micro uppercase tracking-wider text-subtle-foreground">
                Views
              </p>
              <div className="space-y-0.5">
                {HERO_INBOX_VIEWS.map((view) => {
                  const active = selectedView === view.id
                  return (
                    <button
                      key={view.id}
                      type="button"
                      onClick={() => {
                        setSelectedView(view.id)
                        const first =
                          view.id === 'all'
                            ? HERO_DEMO_THREADS[0]
                            : HERO_DEMO_THREADS.find((t) => t.view === view.id)
                        if (first) setSelectedThreadId(first.id)
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer',
                        active
                          ? 'bg-accent text-foreground font-medium'
                          : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Inbox className="h-3.5 w-3.5 opacity-70" />
                        {view.label}
                      </span>
                      <span className="font-mono type-micro text-subtle-foreground">
                        {view.count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rounded-lg border border-border/80 bg-background/80 p-2.5">
              <p className="font-mono type-micro uppercase tracking-wider text-primary-text">
                Try Interactive Demo
              </p>
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                Approve the MCP refund, inspect{' '}
                <code className="font-mono text-foreground">ai_trace</code>, or hit{' '}
                <code className="font-mono text-foreground">⌘K</code>.
              </p>
            </div>
          </aside>

          {/* Pane 2: Conversation List */}
          <div className="hidden border-r border-border bg-background/40 lg:flex lg:flex-col">
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <span className="text-xs font-medium text-foreground">
                Conversations ({visibleThreads.length})
              </span>
              <span className="font-mono type-micro text-subtle-foreground">J / K</span>
            </div>

            <div className="divide-y divide-border/70">
              {visibleThreads.map((thread) => {
                const isSelected = thread.id === activeThread.id
                const displayStatus =
                  thread.id === 'conv_mcp_refund' && mcpDecision === 'approved'
                    ? 'Resolved'
                    : thread.statusLabel
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setSelectedThreadId(thread.id)}
                    className={cn(
                      'flex w-full flex-col gap-1.5 px-3 py-3 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-accent/75' : 'hover:bg-accent/35'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {thread.contactName}
                      </span>
                      <span className="shrink-0 font-mono type-micro text-subtle-foreground">
                        {thread.relativeTime}
                      </span>
                    </div>
                    <p className="truncate text-xs font-medium text-foreground/90">
                      {thread.subject}
                    </p>
                    <p className="line-clamp-1 text-[11px] text-muted-foreground">
                      {thread.snippet}
                    </p>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <ChannelBadge channel={thread.channel} />
                      <span className="truncate font-mono type-micro text-muted-foreground">
                        {displayStatus}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Pane 3: Active Timeline + Composer */}
          <div className="flex min-w-0 flex-col justify-between bg-background/60">
            <div>
              {/* Thread Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-foreground">
                      {activeThread.subject}
                    </h3>
                    <Badge
                      tone={
                        isMcpThread && mcpDecision === 'approved'
                          ? 'success'
                          : isMcpThread && mcpDecision === 'pending'
                            ? 'warning'
                            : activeThread.view === 'resolved'
                              ? 'success'
                              : 'accent'
                      }
                    >
                      {effectiveStatusLabel}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-mono type-caption text-muted-foreground">
                    {activeThread.contactName} · {activeThread.contactEmail}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeThread.presence ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-subtle px-2 py-0.5 font-mono type-micro text-success">
                      <span className="h-1.5 w-1.5 rounded-full bg-success" />
                      {activeThread.presence}
                    </span>
                  ) : null}
                  {activeThread.issueBadge ? (
                    <span className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 font-mono type-micro text-foreground">
                      <GitPullRequest className="h-3 w-3 text-primary-text" />
                      {activeThread.issueBadge.key} · {activeThread.issueBadge.status}
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Timeline Messages */}
              <div className="space-y-3 p-4 text-left">
                {activeThread.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      'rounded-xl border p-3 text-xs leading-relaxed',
                      msg.sender === 'contact' && 'border-border bg-card',
                      msg.sender === 'ai' && 'border-primary/25 bg-primary-subtle/35',
                      msg.sender === 'note' && 'border-warning/35 bg-warning-subtle/50',
                      msg.sender === 'agent' && 'border-border bg-muted/60'
                    )}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        {msg.sender === 'ai' ? (
                          <Bot className="h-3.5 w-3.5 text-primary-text" />
                        ) : msg.sender === 'note' ? (
                          <Sparkles className="h-3.5 w-3.5 text-warning" />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                        {msg.author}
                      </span>
                      <span className="font-mono type-micro text-subtle-foreground">
                        {msg.timestamp}
                      </span>
                    </div>
                    <p className="text-foreground/90">{msg.body}</p>
                    {msg.citations && msg.citations.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.citations.map((cit) => (
                          <span
                            key={cit.id}
                            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 font-mono type-micro text-muted-foreground"
                          >
                            <FileText className="h-2.5 w-2.5 text-primary-text" />[{cit.id}]{' '}
                            {cit.title}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}

                {/* Interactive MCP Tool Approval Card */}
                {activeThread.mcpApproval ? (
                  <div className="rounded-xl border border-primary/35 bg-card p-3.5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-primary-text" />
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {activeThread.mcpApproval.toolName}
                        </span>
                        <Badge tone="neutral">{activeThread.mcpApproval.serverName}</Badge>
                      </div>
                      <span className="font-mono type-micro text-success">
                        Zod Guardrail: amount ≤ ${maxAllowed}
                      </span>
                    </div>

                    <div className="mt-2.5 rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px] text-muted-foreground">
                      <span>
                        {'{ '}invoice_id: &quot;{activeThread.mcpApproval.invoiceId}&quot;,
                        amount_usd:{' '}
                      </span>
                      {editingArgs && mcpDecision === 'pending' ? (
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={refundAmount}
                          onChange={(event) => setRefundAmount(Number(event.target.value))}
                          aria-label="Edit MCP refund amount in USD"
                          className="mx-1 inline-block w-16 rounded border border-input bg-background px-1.5 py-0.5 text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      ) : (
                        <span className="text-foreground font-semibold">{refundAmount}</span>
                      )}
                      <span>
                        , reason: &quot;{activeThread.mcpApproval.reason}&quot; {'}'}
                      </span>
                    </div>

                    {!isAmountValid && mcpDecision === 'pending' ? (
                      <p className="mt-2 font-mono text-[11px] text-destructive">
                        Blocked by server guardrail: amount must be between $1 and ${maxAllowed}.
                      </p>
                    ) : null}

                    {mcpDecision === 'pending' ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!isAmountValid}
                          onClick={handleApproveMcp}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve &amp; Execute
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditingArgs((prev) => !prev)}
                        >
                          {editingArgs ? 'Done Editing' : 'Edit Args'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={handleRejectMcp}>
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    ) : mcpDecision === 'approved' ? (
                      <div className="mt-3 rounded-lg border border-success/30 bg-success-subtle/60 p-2.5 text-xs text-foreground">
                        <div className="mb-1 flex items-center gap-1.5 font-mono type-caption font-medium text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Executed · Refund ${refundAmount.toFixed(2)} confirmed
                        </div>
                        <p>{activeThread.mcpApproval.postApproveReply}</p>
                      </div>
                    ) : (
                      <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive-subtle/60 p-2.5 font-mono type-caption text-destructive">
                        Tool call rejected by agent. Handed off to manual billing queue.
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Custom user-submitted replies */}
                {extraMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className="rounded-xl border border-primary/25 bg-card p-3 text-xs leading-relaxed"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{msg.author}</span>
                      <span className="font-mono type-micro text-subtle-foreground">
                        {msg.timestamp}
                      </span>
                    </div>
                    <p className="text-foreground/90">{msg.body}</p>
                  </div>
                ))}

                {/* Collapsible AI Trace Drawer */}
                <div className="rounded-lg border border-border bg-muted/30">
                  <button
                    type="button"
                    onClick={() => setTraceExpanded((prev) => !prev)}
                    aria-expanded={traceExpanded}
                    className="flex w-full items-center justify-between px-3 py-2 text-left font-mono type-caption text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {traceExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 text-primary-text" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-primary-text" />
                      )}
                      ai_trace · Hybrid RRF {activeThread.aiTrace.retrievalMs} ms ·{' '}
                      {activeThread.aiTrace.model} · {activeThread.aiTrace.costUsd}
                    </span>
                    <span className="hidden sm:inline text-primary-text">
                      conf {activeThread.aiTrace.confidence}
                    </span>
                  </button>
                  {traceExpanded ? (
                    <div className="border-t border-border px-3 py-2 font-mono type-micro text-muted-foreground space-y-1">
                      <p>
                        Tokens: {activeThread.aiTrace.tokens.toLocaleString()} · Markup: $0.00 (BYOK
                        direct)
                      </p>
                      <p>Chunks: {activeThread.aiTrace.chunks.join(', ')}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Quick Reply Composer */}
            <div className="border-t border-border bg-card/80 p-3">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  handleSendQuickReply()
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={draftReply}
                  onChange={(event) => setDraftReply(event.target.value)}
                  placeholder="Try typing a quick reply or /macro..."
                  aria-label="Preview reply input"
                  className="h-8 flex-1 rounded-md border border-input bg-background px-3 text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                <Button type="submit" size="sm" variant="secondary">
                  <Send className="h-3 w-3" />
                  Reply
                </Button>
              </form>
            </div>
          </div>

          {/* Pane 4: Live Customer Card Inspector */}
          <aside className="hidden border-l border-border bg-muted/20 p-3 xl:flex xl:flex-col xl:gap-3">
            <div className="flex items-center justify-between">
              <span className="font-mono type-micro uppercase tracking-wider text-subtle-foreground">
                Live Customer Card
              </span>
              <span className="rounded bg-success-subtle px-1.5 py-0.5 font-mono type-micro text-success">
                HMAC OK
              </span>
            </div>

            <div className="rounded-xl border border-border bg-card p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">{activeThread.contactName}</span>
                <Badge tone="accent">{activeThread.customerCard.plan}</Badge>
              </div>
              <div className="space-y-1.5 border-t border-border pt-2 font-mono type-caption">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">MRR</span>
                  <span className="text-foreground">{activeThread.customerCard.mrr}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Region</span>
                  <span className="text-foreground">{activeThread.customerCard.region}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Last Deploy</span>
                  <span className="text-foreground">{activeThread.customerCard.lastDeploy}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-3 text-left">
              <p className="font-mono type-micro uppercase tracking-wider text-subtle-foreground">
                Keyboard Map
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono type-micro text-muted-foreground">
                <span>
                  <kbd className="rounded border border-border px-1">J/K</kbd> Navigate
                </span>
                <span>
                  <kbd className="rounded border border-border px-1">E</kbd> Resolve
                </span>
                <span>
                  <kbd className="rounded border border-border px-1">H</kbd> Snooze
                </span>
                <span>
                  <kbd className="rounded border border-border px-1">⌘K</kbd> Palette
                </span>
              </div>
            </div>
          </aside>

          <CommandPalettePreview
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            onSelectThread={(threadId) => setSelectedThreadId(threadId)}
            onApproveMcp={handleApproveMcp}
          />
        </div>
      </div>

      <div aria-live="polite" className="sr-only">
        {statusAnnouncement}
      </div>
    </div>
  )
}
