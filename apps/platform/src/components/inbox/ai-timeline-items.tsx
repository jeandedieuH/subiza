import type { AiCitation, AiTrace, TimelineEventDto } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, ChevronRight, FileText, Pencil, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { approveMcpApproval, rejectMcpApproval } from '@/lib/api'
import { toast } from '@/stores/toast-store'

function formatUsageNumber(value: number | null): string {
  return value === null ? 'unknown' : `$${value.toFixed(6)}`
}

export function CitationList({ citations }: { citations: AiCitation[] }) {
  if (citations.length === 0) return null
  return (
    <div className="mt-2.5 border-t border-border/60 pt-2" data-testid="ai-citations">
      <p className="mb-1.5 flex items-center gap-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
        <FileText className="h-2.5 w-2.5 text-primary-text" />
        Sources
      </p>
      <ol className="flex flex-wrap gap-1.5">
        {citations.map((citation, index) => (
          <li
            key={citation.chunkId}
            className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-background/70 px-2 py-0.5 type-caption text-muted-foreground"
          >
            <span className="font-mono type-micro text-primary-text">[{index + 1}]</span>
            <span className="truncate max-w-[200px]">{citation.title}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function AiTraceDetails({ event }: { event: TimelineEventDto }) {
  const trace = event.channelMeta?.trace as AiTrace | undefined
  if (!trace) return null

  const totalCost = trace.usage.reduce((sum, item) => sum + (item.estimatedCostUsd ?? 0), 0)
  const totalTokens = trace.usage.reduce(
    (sum, item) => sum + item.inputTokens + item.outputTokens,
    0
  )

  return (
    <details
      className="group rounded-xl border border-border/80 bg-card/70 px-3.5 py-2.5 text-xs surface-elevated"
      data-testid="ai-trace"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium text-muted-foreground">
        <span className="flex items-center gap-2">
          <ChevronRight className="h-3.5 w-3.5 text-subtle-foreground transition-transform group-open:rotate-90" />
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary-subtle text-primary-text">
            <Bot className="h-3 w-3" />
          </span>
          <span className="text-foreground/90">AI trace</span>
          <Badge pill>{trace.mode}</Badge>
        </span>
        <span className="flex items-center gap-2 font-mono type-micro text-subtle-foreground tabular-nums">
          <span>{trace.usage.length} calls</span>
          <span>·</span>
          <span>{totalTokens.toLocaleString()} tok</span>
          <span>·</span>
          <span>{formatUsageNumber(totalCost)}</span>
        </span>
      </summary>
      <div className="mt-3 space-y-3 border-t border-border/60 pt-3 text-muted-foreground">
        {trace.router ? (
          <div>
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Router classification
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border/70 bg-background p-2.5 font-mono type-micro">
              {JSON.stringify(trace.router, null, 2)}
            </pre>
          </div>
        ) : null}
        <div>
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            Usage ledger
          </p>
          <div className="mt-1.5 divide-y divide-border/60 rounded-lg border border-border/70 bg-background">
            {trace.usage.map((usage) => (
              <div
                key={`${usage.tier}-${usage.provider}-${usage.model}-${usage.latencyMs}`}
                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 type-caption"
              >
                <span className="font-medium text-foreground/90">
                  {usage.tier}:{' '}
                  <span className="font-mono text-muted-foreground">
                    {usage.provider}/{usage.model}
                  </span>
                </span>
                <span className="font-mono type-micro text-subtle-foreground tabular-nums">
                  {usage.inputTokens}+{usage.outputTokens} tok · {usage.latencyMs}ms ·{' '}
                  {formatUsageNumber(usage.estimatedCostUsd)}
                </span>
              </div>
            ))}
          </div>
        </div>
        {trace.toolCalls.length > 0 ? (
          <div>
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Tool calls
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border/70 bg-background p-2.5 font-mono type-micro">
              {JSON.stringify(trace.toolCalls, null, 2)}
            </pre>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 type-caption text-subtle-foreground">
          <Badge tone={trace.piiRedaction.enabled ? 'success' : 'neutral'}>
            PII redaction:{' '}
            {trace.piiRedaction.enabled
              ? `${trace.piiRedaction.placeholders} placeholders`
              : 'disabled'}
          </Badge>
          <Badge>{trace.retrievedChunkIds.length} retrieved chunks</Badge>
        </div>
      </div>
    </details>
  )
}

export function ToolApprovalCard({
  workspaceId,
  event,
  isResolved
}: {
  workspaceId: string
  event: TimelineEventDto
  isResolved: boolean
}) {
  const queryClient = useQueryClient()
  const meta = event.channelMeta ?? {}
  const approvalId = typeof meta.approvalId === 'string' ? meta.approvalId : ''
  const toolName = typeof meta.toolName === 'string' ? meta.toolName : 'unknown tool'
  const serverName = typeof meta.serverName === 'string' ? meta.serverName : 'MCP server'
  const initialArguments = JSON.stringify(meta.arguments ?? {}, null, 2)
  const [isEditing, setIsEditing] = useState(false)
  const [editedArguments, setEditedArguments] = useState(initialArguments)
  const [localError, setLocalError] = useState<string | null>(null)

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['conversation', workspaceId, event.conversationId]
      }),
      queryClient.invalidateQueries({ queryKey: ['mcp-approvals', workspaceId] })
    ])
  }

  const approveMutation = useMutation({
    mutationFn: async () => {
      let parsedArguments: Record<string, unknown> | undefined
      if (isEditing) {
        try {
          parsedArguments = JSON.parse(editedArguments) as Record<string, unknown>
        } catch {
          throw new Error('Edited arguments must be valid JSON')
        }
      }
      return approveMcpApproval({
        workspaceId,
        approvalId,
        ...(parsedArguments ? { data: { arguments: parsedArguments } } : {})
      })
    },
    onSuccess: async () => {
      toast.success('Tool execution approved', `${toolName} executed via ${serverName}`)
      await invalidate()
    },
    onError: (error) => {
      const msg = error instanceof Error ? error.message : 'Approval failed'
      setLocalError(msg)
      toast.error('Approval failed', msg)
    }
  })

  const rejectMutation = useMutation({
    mutationFn: () => rejectMcpApproval({ workspaceId, approvalId, reason: 'Rejected from inbox' }),
    onSuccess: async () => {
      toast.info('Tool execution rejected', toolName)
      await invalidate()
    },
    onError: (error) => {
      toast.error('Rejection failed', error instanceof Error ? error.message : 'Request failed')
    }
  })

  const isPending = !isResolved
  return (
    <div
      className="relative w-full max-w-[90%] overflow-hidden rounded-xl border border-warning/45 bg-warning-subtle/45 p-4 text-xs shadow-sm"
      data-testid="mcp-approval-card"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-warning/60 via-primary/70 to-warning/60"
      />
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-warning/35 bg-warning-subtle text-warning">
            <ShieldAlert className="h-4 w-4" />
          </span>
          <div>
            <p className="font-semibold text-foreground">Approve MCP tool execution</p>
            <p className="type-caption text-muted-foreground">
              <span className="font-mono text-foreground/90">{toolName}</span> on {serverName}
            </p>
          </div>
        </div>
        <Badge dot pill tone={isPending ? 'warning' : 'success'}>
          {isPending ? 'Pending approval' : 'Resolved'}
        </Badge>
      </div>

      {isEditing ? (
        <Textarea
          mono
          value={editedArguments}
          onChange={(event) => setEditedArguments(event.target.value)}
          className="min-h-28 bg-background/90"
          aria-label="Edit MCP tool arguments"
        />
      ) : (
        <pre className="max-h-40 overflow-auto rounded-lg border border-border/80 bg-background/90 p-2.5 font-mono type-caption text-foreground/90">
          {initialArguments}
        </pre>
      )}

      {localError ? <p className="mt-2 type-caption text-destructive">{localError}</p> : null}
      {approveMutation.error ? (
        <p className="mt-2 type-caption text-destructive">{approveMutation.error.message}</p>
      ) : null}

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="xs"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => setIsEditing((value) => !value)}
        >
          <Pencil className="h-3 w-3" />
          {isEditing ? 'Preview' : 'Edit args'}
        </Button>
        <Button
          variant="secondary"
          size="xs"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => rejectMutation.mutate()}
        >
          <X className="h-3 w-3" />
          Reject
        </Button>
        <Button
          size="xs"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => approveMutation.mutate()}
        >
          <Check className="h-3 w-3" />
          {approveMutation.isPending ? 'Running...' : 'Approve'}
        </Button>
      </div>
    </div>
  )
}
