import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { AiCitation, AiTrace, TimelineEventDto } from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Bot, Check, ChevronRight, FileText, Pencil, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { approveMcpApproval, rejectMcpApproval } from '@/lib/api'
import { toast } from '@/stores/toast-store'

function formatUsageNumber(value: number | null, unknownLabel: string): string {
  return value === null ? unknownLabel : `$${value.toFixed(6)}`
}

export function CitationList({ citations }: { citations: AiCitation[] }) {
  if (citations.length === 0) return null
  return (
    <div className="mt-2.5 border-t border-border/60 pt-2" data-testid="ai-citations">
      <p className="mb-1.5 flex items-center gap-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
        <FileText className="h-2.5 w-2.5 text-primary-text" />
        <Trans comment="Heading above list of knowledge base source citations">Sources</Trans>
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
  const { t } = useLingui()
  const trace = event.channelMeta?.trace as AiTrace | undefined
  if (!trace) return null

  const unknownLabel = t({
    message: 'unknown',
    comment: 'Fallback shown when AI usage cost is unavailable'
  })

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
          <span className="text-foreground/90">
            <Trans comment="Header label for collapsible AI execution trace">AI trace</Trans>
          </span>
          <Badge pill>{trace.mode}</Badge>
        </span>
        <span className="flex items-center gap-2 font-mono type-micro text-subtle-foreground tabular-nums">
          <span>
            <Plural
              value={trace.usage.length}
              one="# call"
              other="# calls"
              comment="Number of AI model calls recorded in trace"
            />
          </span>
          <span>·</span>
          <span>
            <Trans comment="Abbreviated token count in AI trace summary">
              {totalTokens.toLocaleString()} tok
            </Trans>
          </span>
          <span>·</span>
          <span>{formatUsageNumber(totalCost, unknownLabel)}</span>
        </span>
      </summary>
      <div className="mt-3 space-y-3 border-t border-border/60 pt-3 text-muted-foreground">
        {trace.router ? (
          <div>
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              <Trans>Router classification</Trans>
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border/70 bg-background p-2.5 font-mono type-micro">
              {JSON.stringify(trace.router, null, 2)}
            </pre>
          </div>
        ) : null}
        <div>
          <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
            <Trans>Usage ledger</Trans>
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
                  {formatUsageNumber(usage.estimatedCostUsd, unknownLabel)}
                </span>
              </div>
            ))}
          </div>
        </div>
        {trace.toolCalls.length > 0 ? (
          <div>
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              <Trans>Tool calls</Trans>
            </p>
            <pre className="mt-1.5 overflow-x-auto rounded-lg border border-border/70 bg-background p-2.5 font-mono type-micro">
              {JSON.stringify(trace.toolCalls, null, 2)}
            </pre>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 type-caption text-subtle-foreground">
          <Badge tone={trace.piiRedaction.enabled ? 'success' : 'neutral'}>
            {trace.piiRedaction.enabled ? (
              <Trans comment="Badge showing redacted PII placeholder count in AI trace">
                PII redaction:{' '}
                <Plural
                  value={trace.piiRedaction.placeholders}
                  one="# placeholder"
                  other="# placeholders"
                />
              </Trans>
            ) : (
              <Trans comment="Badge showing PII redaction is disabled">
                PII redaction: disabled
              </Trans>
            )}
          </Badge>
          <Badge>
            <Plural
              value={trace.retrievedChunkIds.length}
              one="# retrieved chunk"
              other="# retrieved chunks"
              comment="Badge showing number of KB chunks retrieved by AI"
            />
          </Badge>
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
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const meta = event.channelMeta ?? {}
  const approvalId = typeof meta.approvalId === 'string' ? meta.approvalId : ''
  const toolName =
    typeof meta.toolName === 'string'
      ? meta.toolName
      : t({ message: 'unknown tool', comment: 'Fallback when MCP tool name is missing' })
  const serverName =
    typeof meta.serverName === 'string'
      ? meta.serverName
      : t({ message: 'MCP server', comment: 'Fallback when MCP server name is missing' })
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
          throw new Error(t`Edited arguments must be valid JSON`)
        }
      }
      return approveMcpApproval({
        workspaceId,
        approvalId,
        ...(parsedArguments ? { data: { arguments: parsedArguments } } : {})
      })
    },
    onSuccess: async () => {
      toast.success(
        t`Tool execution approved`,
        t({
          message: `${toolName} executed via ${serverName}`,
          comment: 'Toast description after an approved MCP tool runs'
        })
      )
      await invalidate()
    },
    onError: (error) => {
      const msg = error instanceof Error ? error.message : t`Approval failed`
      setLocalError(msg)
      toast.error(t`Approval failed`, msg)
    }
  })

  const rejectMutation = useMutation({
    mutationFn: () => rejectMcpApproval({ workspaceId, approvalId, reason: 'Rejected from inbox' }),
    onSuccess: async () => {
      toast.info(t`Tool execution rejected`, toolName)
      await invalidate()
    },
    onError: (error) => {
      toast.error(t`Rejection failed`, error instanceof Error ? error.message : t`Request failed`)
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
            <p className="font-semibold text-foreground">
              <Trans>Approve MCP tool execution</Trans>
            </p>
            <p className="type-caption text-muted-foreground">
              <Trans comment="Subtitle identifying MCP tool name and host server">
                <span className="font-mono text-foreground/90">{toolName}</span> on {serverName}
              </Trans>
            </p>
          </div>
        </div>
        <Badge dot pill tone={isPending ? 'warning' : 'success'}>
          {isPending ? (
            <Trans comment="Badge for MCP tool approval awaiting decision">Pending approval</Trans>
          ) : (
            <Trans comment="Badge for completed MCP tool approval">Resolved</Trans>
          )}
        </Badge>
      </div>

      {isEditing ? (
        <Textarea
          mono
          value={editedArguments}
          onChange={(event) => setEditedArguments(event.target.value)}
          className="min-h-28 bg-background/90"
          aria-label={t`Edit MCP tool arguments`}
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
          {isEditing ? (
            <Trans comment="Button switching JSON editor back to read-only preview">Preview</Trans>
          ) : (
            <Trans comment="Button to edit MCP tool JSON arguments">Edit args</Trans>
          )}
        </Button>
        <Button
          variant="secondary"
          size="xs"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => rejectMutation.mutate()}
        >
          <X className="h-3 w-3" />
          <Trans comment="Button rejecting a pending MCP tool call">Reject</Trans>
        </Button>
        <Button
          size="xs"
          disabled={!isPending || approveMutation.isPending || rejectMutation.isPending}
          onClick={() => approveMutation.mutate()}
        >
          <Check className="h-3 w-3" />
          {approveMutation.isPending ? (
            <Trans comment="Button label while executing an approved MCP tool">Running...</Trans>
          ) : (
            <Trans comment="Button approving a pending MCP tool call">Approve</Trans>
          )}
        </Button>
      </div>
    </div>
  )
}
