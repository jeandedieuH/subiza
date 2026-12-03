import type { AiCitation, AiTrace, TimelineEventDto } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, Pencil, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { approveMcpApproval, rejectMcpApproval } from '@/lib/api'

function formatUsageNumber(value: number | null): string {
  return value === null ? 'unknown' : `$${value.toFixed(6)}`
}

export function CitationList({ citations }: { citations: AiCitation[] }) {
  if (citations.length === 0) return null
  return (
    <div className="mt-2 border-t border-border/70 pt-2" data-testid="ai-citations">
      <p className="mb-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
        Sources
      </p>
      <ol className="space-y-1">
        {citations.map((citation, index) => (
          <li key={citation.chunkId} className="type-caption text-muted-foreground">
            <span className="font-mono text-primary-text">[{index + 1}]</span> {citation.title}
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
  return (
    <details
      className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs"
      data-testid="ai-trace"
    >
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-muted-foreground">
        <Bot className="h-3.5 w-3.5 text-primary-text" />
        AI trace · {trace.mode} · {trace.usage.length} model calls · {formatUsageNumber(totalCost)}
      </summary>
      <div className="mt-3 space-y-3 text-muted-foreground">
        {trace.router ? (
          <div>
            <p className="type-micro font-semibold uppercase text-subtle-foreground">Router</p>
            <pre className="mt-1 overflow-x-auto rounded bg-background p-2 font-mono type-micro">
              {JSON.stringify(trace.router, null, 2)}
            </pre>
          </div>
        ) : null}
        <div>
          <p className="type-micro font-semibold uppercase text-subtle-foreground">Usage ledger</p>
          <div className="mt-1 space-y-1">
            {trace.usage.map((usage) => (
              <div
                key={`${usage.tier}-${usage.provider}-${usage.model}-${usage.latencyMs}`}
                className="flex justify-between gap-3 type-caption"
              >
                <span>
                  {usage.tier}: {usage.provider}/{usage.model}
                </span>
                <span className="font-mono">
                  {usage.inputTokens}+{usage.outputTokens} tok · {usage.latencyMs}ms ·{' '}
                  {formatUsageNumber(usage.estimatedCostUsd)}
                </span>
              </div>
            ))}
          </div>
        </div>
        {trace.toolCalls.length > 0 ? (
          <div>
            <p className="type-micro font-semibold uppercase text-subtle-foreground">Tool calls</p>
            <pre className="mt-1 overflow-x-auto rounded bg-background p-2 font-mono type-micro">
              {JSON.stringify(trace.toolCalls, null, 2)}
            </pre>
          </div>
        ) : null}
        <p className="type-caption">
          PII redaction:{' '}
          {trace.piiRedaction.enabled
            ? `${trace.piiRedaction.placeholders} placeholders`
            : 'disabled'}{' '}
          · {trace.retrievedChunkIds.length} retrieved chunks
        </p>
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
    onSuccess: invalidate,
    onError: (error) => setLocalError(error instanceof Error ? error.message : 'Approval failed')
  })

  const rejectMutation = useMutation({
    mutationFn: () => rejectMcpApproval({ workspaceId, approvalId, reason: 'Rejected from inbox' }),
    onSuccess: invalidate
  })

  const isPending = !isResolved
  return (
    <div
      className="w-full max-w-[86%] rounded-lg border border-warning/50 bg-warning-subtle/70 p-3 text-xs"
      data-testid="mcp-approval-card"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-warning" />
          <div>
            <p className="font-semibold">Approve MCP tool execution</p>
            <p className="type-caption text-muted-foreground">
              {toolName} on {serverName}
            </p>
          </div>
        </div>
        <Badge tone={isPending ? 'warning' : 'success'}>{isPending ? 'pending' : 'resolved'}</Badge>
      </div>

      {isEditing ? (
        <textarea
          value={editedArguments}
          onChange={(event) => setEditedArguments(event.target.value)}
          className="min-h-28 w-full rounded-md border border-border bg-background p-2 font-mono type-caption"
          aria-label="Edit MCP tool arguments"
        />
      ) : (
        <pre className="max-h-36 overflow-auto rounded-md border border-border bg-background p-2 font-mono type-caption">
          {initialArguments}
        </pre>
      )}

      {localError ? <p className="mt-2 type-caption text-destructive">{localError}</p> : null}
      {approveMutation.error ? (
        <p className="mt-2 type-caption text-destructive">{approveMutation.error.message}</p>
      ) : null}

      <div className="mt-3 flex items-center justify-end gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => setIsEditing((value) => !value)}
          className="h-7 gap-1 px-2 type-caption"
        >
          <Pencil className="h-3 w-3" />
          {isEditing ? 'Preview' : 'Edit'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => rejectMutation.mutate()}
          className="h-7 gap-1 px-2 type-caption"
        >
          <X className="h-3 w-3" />
          Reject
        </Button>
        <Button
          size="sm"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => approveMutation.mutate()}
          className="h-7 gap-1 px-2 type-caption"
        >
          <Check className="h-3 w-3" />
          {approveMutation.isPending ? 'Running...' : 'Approve'}
        </Button>
      </div>
    </div>
  )
}
