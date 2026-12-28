import { Trans, useLingui } from '@lingui/react/macro'
import type { ConversationSummaryDto } from '@subiza/shared'
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

function useNowTick(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [enabled])
  return now
}

function formatDeltaShort(ms: number): string {
  const absSec = Math.max(0, Math.floor(Math.abs(ms) / 1000))
  if (absSec < 60) return `${absSec}s`
  const absMin = Math.floor(absSec / 60)
  if (absMin < 60) return `${absMin}m`
  const absHr = Math.floor(absMin / 60)
  if (absHr < 24) {
    const remMin = absMin % 60
    return remMin > 0 ? `${absHr}h ${remMin}m` : `${absHr}h`
  }
  const absDays = Math.floor(absHr / 24)
  return `${absDays}d`
}

interface ActiveSlaTarget {
  kind: 'first_response' | 'resolution'
  dueMs: number
  remainingMs: number
  state: 'breached' | 'warning' | 'ok' | 'met'
}

function resolvePrimarySlaTarget(
  conversation: ConversationSummaryDto,
  nowMs: number
): ActiveSlaTarget | null {
  const frtDue = conversation.firstResponseDueAt
    ? new Date(conversation.firstResponseDueAt).getTime()
    : null
  const frtAt = conversation.firstRespondedAt
    ? new Date(conversation.firstRespondedAt).getTime()
    : null
  const resDue = conversation.resolutionDueAt
    ? new Date(conversation.resolutionDueAt).getTime()
    : null
  const resAt = conversation.resolvedAt ? new Date(conversation.resolvedAt).getTime() : null

  if (!frtDue && !resDue) return null

  const isClosed = conversation.status === 'resolved'
  if (frtDue && frtAt === null && !isClosed) {
    const remainingMs = frtDue - nowMs
    const state =
      remainingMs < 0
        ? 'breached'
        : conversation.slaStatus === 'warning' || remainingMs <= 15 * 60_000
          ? 'warning'
          : 'ok'
    return { kind: 'first_response', dueMs: frtDue, remainingMs, state }
  }

  if (resDue && resAt === null && !isClosed) {
    const remainingMs = resDue - nowMs
    const state =
      remainingMs < 0
        ? 'breached'
        : conversation.slaStatus === 'warning' || remainingMs <= 30 * 60_000
          ? 'warning'
          : 'ok'
    return { kind: 'resolution', dueMs: resDue, remainingMs, state }
  }

  // Closed conversation: show final SLA verdict.
  const frtMissed = Boolean(frtDue && frtAt && frtAt > frtDue)
  const resMissed = Boolean(resDue && resAt && resAt > resDue)
  const targetDue = resDue ?? frtDue ?? nowMs
  return {
    kind: resDue ? 'resolution' : 'first_response',
    dueMs: targetDue,
    remainingMs: 0,
    state: frtMissed || resMissed ? 'breached' : 'met'
  }
}

/** Compact SLA pill for conversation list rows. */
export function SlaListBadge({ conversation }: { conversation: ConversationSummaryDto }) {
  const { t } = useLingui()
  const hasActiveDue = Boolean(
    conversation.status !== 'resolved' &&
      (conversation.firstResponseDueAt || conversation.resolutionDueAt)
  )
  const nowMs = useNowTick(hasActiveDue)
  const target = resolvePrimarySlaTarget(conversation, nowMs)

  if (!target || target.state === 'met') return null

  // In the compact list, always show breached & warning; show 'ok' only when due within 2 hours.
  if (target.state === 'ok' && target.remainingMs > 2 * 60 * 60_000) return null

  const delta = formatDeltaShort(target.remainingMs)
  const isBreach = target.state === 'breached'
  const isWarn = target.state === 'warning'

  return (
    <span
      title={
        isBreach
          ? t({
              message: `SLA breached ${delta} ago`,
              comment: 'Tooltip for breached SLA pill in conversation list'
            })
          : t({
              message: `SLA due in ${delta}`,
              comment: 'Tooltip for upcoming SLA countdown pill in conversation list'
            })
      }
      className={cn(
        'inline-flex items-center gap-0.5 rounded border px-1 py-0.5 font-mono text-[9px] tabular-nums',
        isBreach
          ? 'border-destructive/40 bg-destructive-subtle/65 text-destructive'
          : isWarn
            ? 'border-warning/40 bg-warning-subtle/65 text-warning'
            : 'border-border/80 bg-card text-muted-foreground'
      )}
    >
      <Clock className="h-2.5 w-2.5" />
      {isBreach ? `-${delta}` : delta}
    </span>
  )
}

/** Live SLA status badge shown in the conversation timeline header. */
export function SlaHeaderPill({ conversation }: { conversation: ConversationSummaryDto }) {
  const { t } = useLingui()
  const hasActiveDue = Boolean(
    conversation.status !== 'resolved' &&
      (conversation.firstResponseDueAt || conversation.resolutionDueAt)
  )
  const nowMs = useNowTick(hasActiveDue)
  const target = resolvePrimarySlaTarget(conversation, nowMs)

  if (!target) return null

  const kindLabel =
    target.kind === 'first_response'
      ? t({ message: 'FRT', comment: 'Short abbreviation for First Response Time SLA' })
      : t({ message: 'Resolution', comment: 'Short label for Resolution SLA target' })
  const delta = formatDeltaShort(target.remainingMs)

  const toneClass =
    target.state === 'breached'
      ? 'border-destructive/40 bg-destructive-subtle/60 text-destructive'
      : target.state === 'warning'
        ? 'border-warning/40 bg-warning-subtle/60 text-warning'
        : target.state === 'met'
          ? 'border-success/40 bg-success-subtle/60 text-success'
          : 'border-border/80 bg-card text-muted-foreground'

  return (
    <span
      title={new Date(target.dueMs).toLocaleString()}
      className={cn(
        'hidden lg:inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums',
        toneClass
      )}
    >
      {target.state === 'breached' ? (
        <AlertTriangle className="h-3 w-3 shrink-0" />
      ) : target.state === 'met' ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" />
      ) : (
        <Clock className="h-3 w-3 shrink-0" />
      )}
      <span>
        {target.state === 'met'
          ? t({ message: 'SLA Met', comment: 'Header pill when resolved conversation met SLA' })
          : target.state === 'breached'
            ? `${kindLabel} -${delta}`
            : `${kindLabel} ${delta}`}
      </span>
    </span>
  )
}

/** Detailed First Response + Resolution SLA breakdown card for the Contact Inspector sidebar. */
export function SlaInspectorCard({ conversation }: { conversation: ConversationSummaryDto }) {
  const { t } = useLingui()
  const hasAny = Boolean(conversation.firstResponseDueAt || conversation.resolutionDueAt)
  const nowMs = useNowTick(hasAny && conversation.status !== 'resolved')

  if (!hasAny) return null

  function renderRow({
    label,
    dueAt,
    completedAt
  }: {
    label: string
    dueAt: string | null | undefined
    completedAt: string | null | undefined
  }) {
    if (!dueAt) return null
    const dueMs = new Date(dueAt).getTime()
    const doneMs = completedAt ? new Date(completedAt).getTime() : null
    const breached = doneMs !== null ? doneMs > dueMs : nowMs > dueMs
    const met = doneMs !== null && doneMs <= dueMs
    const remainingMs = dueMs - nowMs

    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2 text-xs">
        <div className="min-w-0">
          <p className="type-micro text-subtle-foreground">{label}</p>
          <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
            {new Date(dueMs).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            })}
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums',
            breached
              ? 'border-destructive/40 bg-destructive-subtle/60 text-destructive'
              : met
                ? 'border-success/40 bg-success-subtle/60 text-success'
                : remainingMs <= 30 * 60_000
                  ? 'border-warning/40 bg-warning-subtle/60 text-warning'
                  : 'border-border/80 bg-card text-foreground'
          )}
        >
          {met
            ? t({ message: 'Met', comment: 'SLA target satisfied status' })
            : breached
              ? doneMs !== null
                ? t({ message: 'Breached', comment: 'SLA target missed status' })
                : `-${formatDeltaShort(remainingMs)}`
              : formatDeltaShort(remainingMs)}
        </span>
      </div>
    )
  }

  return (
    <section className="space-y-2">
      <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
        <Trans>SLA Targets</Trans>
      </p>
      <div className="space-y-1.5">
        {renderRow({
          label: t`First Response`,
          dueAt: conversation.firstResponseDueAt,
          completedAt: conversation.firstRespondedAt
        })}
        {renderRow({
          label: t`Resolution`,
          dueAt: conversation.resolutionDueAt,
          completedAt: conversation.resolvedAt
        })}
      </div>
    </section>
  )
}
