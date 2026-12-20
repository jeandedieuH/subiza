import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { CopilotMessageDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, ChevronDown, ChevronRight, CornerDownLeft, Plus, Send, Sparkles } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { MarkdownContent } from '@/components/inbox/markdown-content'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  createCopilotThreadApi,
  fetchCopilotMessages,
  fetchCopilotThreads,
  sendCopilotMessageApi
} from '@/lib/api'
import { useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

const QUICK_PROMPTS: ReadonlyArray<{ id: string; label: MessageDescriptor }> = [
  { id: 'summarize', label: msg`Summarize this thread` },
  { id: 'policy', label: msg`What policy applies?` },
  { id: 'reply', label: msg`Draft a polite reply` },
  { id: 'troubleshoot', label: msg`Show troubleshooting steps` }
] as const

interface CopilotTabProps {
  workspaceId: string
  conversationId: string | null
}

function CopilotMessageCard({
  message,
  onInsertReply
}: {
  message: CopilotMessageDto
  onInsertReply: (markdown: string) => void
}) {
  const [stepsOpen, setStepsOpen] = useState(false)
  const isAssistant = message.role === 'assistant'
  const insertable =
    message.suggestedReplyMarkdown || (isAssistant ? message.contentMarkdown : null)

  return (
    <div
      className={
        isAssistant
          ? 'rounded-xl border border-border/80 bg-card p-3 space-y-2'
          : 'ml-6 rounded-xl border border-primary/30 bg-primary-subtle/50 p-2.5 text-xs text-foreground'
      }
    >
      <div className="flex items-center justify-between gap-2 type-micro text-subtle-foreground">
        <span className="font-semibold uppercase tracking-wider">
          {isAssistant ? (
            <Trans comment="Message sender label for AI Copilot">Copilot</Trans>
          ) : (
            <Trans comment="Message sender label for current agent user">You</Trans>
          )}
        </span>
        <span>
          {new Date(message.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
          })}
        </span>
      </div>

      {isAssistant && message.steps.length > 0 ? (
        <div>
          <button
            type="button"
            onClick={() => setStepsOpen((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1 type-micro font-medium text-muted-foreground hover:text-foreground"
          >
            {stepsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <Plural
              value={message.steps.length}
              one="# reasoning step"
              other="# reasoning steps"
              comment="Toggle label showing count of Copilot reasoning steps"
            />
          </button>
          {stepsOpen ? (
            <ul className="mt-1.5 space-y-1 rounded-lg border border-border/70 bg-background/70 p-2 type-micro text-muted-foreground">
              {message.steps.map((step) => (
                <li key={`${step.kind}-${step.label}-${step.detail ?? ''}`}>
                  <span className="font-mono uppercase text-primary-text">[{step.kind}]</span>{' '}
                  {step.label}
                  {step.detail ? ` — ${step.detail}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="text-xs">
        <MarkdownContent markdown={message.contentMarkdown} />
      </div>

      {isAssistant && message.citations.length > 0 ? (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {message.citations.map((cit) => (
            <Badge key={cit.chunkId} pill tone="neutral" title={cit.excerpt}>
              {cit.title}
            </Badge>
          ))}
        </div>
      ) : null}

      {isAssistant && message.suggestedReplyMarkdown ? (
        <div className="rounded-lg border border-primary/25 bg-primary-subtle/30 p-2.5 space-y-2">
          <p className="type-micro font-semibold uppercase tracking-wider text-primary-text">
            <Trans>Suggested Reply</Trans>
          </p>
          <div className="text-xs">
            <MarkdownContent markdown={message.suggestedReplyMarkdown} />
          </div>
        </div>
      ) : null}

      {isAssistant && insertable ? (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-testid="copilot-insert-reply"
            onClick={() => onInsertReply(insertable)}
          >
            <CornerDownLeft className="h-3 w-3" />
            <Trans>Insert into Reply</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function CopilotTab({ workspaceId, conversationId }: CopilotTabProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { requestComposerInsert } = useInboxStore()
  const [scope, setScope] = useState<'conversation' | 'global'>(
    conversationId ? 'conversation' : 'global'
  )
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null)
  const [promptText, setPromptText] = useState('')

  useEffect(() => {
    setScope(conversationId ? 'conversation' : 'global')
    setSelectedThreadId(null)
  }, [conversationId])

  const threadsQuery = useQuery({
    queryKey: [
      'copilot-threads',
      workspaceId,
      scope === 'conversation' ? conversationId : 'global'
    ],
    queryFn: () =>
      fetchCopilotThreads(
        workspaceId,
        scope === 'conversation' && conversationId ? conversationId : undefined
      ),
    enabled: Boolean(workspaceId)
  })

  const threads = threadsQuery.data?.threads ?? []
  const activeThreadId = selectedThreadId ?? threads[0]?.id ?? null

  const messagesQuery = useQuery({
    queryKey: ['copilot-messages', workspaceId, activeThreadId],
    queryFn: () => fetchCopilotMessages(workspaceId, activeThreadId ?? ''),
    enabled: Boolean(workspaceId && activeThreadId)
  })

  const createThreadMutation = useMutation({
    mutationFn: () =>
      createCopilotThreadApi({
        workspaceId,
        conversationId: scope === 'conversation' ? conversationId : null
      }),
    onSuccess: async (res) => {
      setSelectedThreadId(res.thread.id)
      await queryClient.invalidateQueries({ queryKey: ['copilot-threads', workspaceId] })
    },
    onError: (err) => toast.error(t`Could not start Copilot chat`, err.message)
  })

  const sendMutation = useMutation({
    mutationFn: async (contentMarkdown: string) => {
      let threadId = activeThreadId
      if (!threadId) {
        const created = await createCopilotThreadApi({
          workspaceId,
          conversationId: scope === 'conversation' ? conversationId : null
        })
        threadId = created.thread.id
        setSelectedThreadId(threadId)
      }
      return sendCopilotMessageApi({
        workspaceId,
        threadId,
        contentMarkdown,
        includeCitations: true
      })
    },
    onSuccess: async (_data) => {
      setPromptText('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['copilot-threads', workspaceId] }),
        queryClient.invalidateQueries({ queryKey: ['copilot-messages', workspaceId] })
      ])
    },
    onError: (err) => toast.error(t`Copilot failed`, err.message)
  })

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const clean = promptText.trim()
    if (!clean || sendMutation.isPending) return
    sendMutation.mutate(clean)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="copilot-sidebar">
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background p-0.5">
          {conversationId ? (
            <button
              type="button"
              onClick={() => {
                setScope('conversation')
                setSelectedThreadId(null)
              }}
              className={`cursor-pointer rounded-md px-2 py-0.5 type-micro font-medium ${
                scope === 'conversation'
                  ? 'bg-accent text-foreground'
                  : 'text-subtle-foreground hover:text-foreground'
              }`}
            >
              <Trans>This Thread</Trans>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setScope('global')
              setSelectedThreadId(null)
            }}
            className={`cursor-pointer rounded-md px-2 py-0.5 type-micro font-medium ${
              scope === 'global'
                ? 'bg-accent text-foreground'
                : 'text-subtle-foreground hover:text-foreground'
            }`}
          >
            <Trans>All Threads</Trans>
          </button>
        </div>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => createThreadMutation.mutate()}
          disabled={createThreadMutation.isPending}
          title={t`Start new Copilot thread`}
        >
          <Plus className="h-3 w-3" />
          <Trans comment="Button starting a new Copilot chat thread">New</Trans>
        </Button>
      </div>

      {threads.length > 1 ? (
        <div className="flex gap-1 overflow-x-auto border-b border-border/60 px-3 py-1.5">
          {threads.slice(0, 6).map((thread) => (
            <button
              key={thread.id}
              type="button"
              onClick={() => setSelectedThreadId(thread.id)}
              className={`max-w-32 shrink-0 cursor-pointer truncate rounded-md border px-2 py-0.5 type-micro ${
                thread.id === activeThreadId
                  ? 'border-primary/40 bg-primary-subtle/50 text-foreground'
                  : 'border-border/70 bg-background/70 text-muted-foreground hover:text-foreground'
              }`}
            >
              {thread.title || t`Untitled chat`}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {!messagesQuery.data?.messages.length ? (
          <div className="rounded-xl border border-dashed border-border/80 bg-background/50 p-4 text-center space-y-3">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-primary-subtle text-primary-text">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-foreground">
                <Trans>Ask Subiza Copilot</Trans>
              </p>
              <p className="mt-1 type-caption text-muted-foreground">
                <Trans>Summarize context, verify KB policies, or draft a tailored reply.</Trans>
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PROMPTS.map((q) => {
                const label = t(q.label)
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => sendMutation.mutate(label)}
                    disabled={sendMutation.isPending}
                    className="cursor-pointer rounded-full border border-border/80 bg-card px-2.5 py-1 type-micro text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          messagesQuery.data.messages.map((msg) => (
            <CopilotMessageCard
              key={msg.id}
              message={msg}
              onInsertReply={(markdown) => {
                requestComposerInsert(markdown)
                toast.success(t`Inserted into reply composer`)
              }}
            />
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-border/80 p-3 space-y-2">
        <Textarea
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder={t`Ask Copilot anything about this thread...`}
          className="min-h-16 resize-none text-xs"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              handleSubmit(e)
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 type-micro text-subtle-foreground">
            <Sparkles className="h-3 w-3 text-primary-text" />
            <Trans>KB + PII protected</Trans>
          </span>
          <Button type="submit" size="xs" disabled={sendMutation.isPending || !promptText.trim()}>
            <Send className="h-3 w-3" />
            {sendMutation.isPending ? (
              <Trans comment="Button state while Copilot generates a response">Thinking...</Trans>
            ) : (
              <Trans comment="Submit button sending question to Copilot">Ask</Trans>
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
