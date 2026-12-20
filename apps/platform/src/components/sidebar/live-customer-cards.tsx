import { Trans, useLingui } from '@lingui/react/macro'
import { type LiveCardBlock, type LiveCardResultDto, safeHref } from '@subiza/shared'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchLiveCards, performLiveCardAction } from '@/lib/api'
import { toast } from '@/stores/toast-store'

function LiveBlock({ block }: { block: LiveCardBlock }) {
  switch (block.type) {
    case 'header':
      return (
        <div>
          <p className="text-xs font-semibold text-foreground">{block.title}</p>
          {block.subtitle ? (
            <p className="type-caption text-subtle-foreground">{block.subtitle}</p>
          ) : null}
        </div>
      )
    case 'key_value':
      return (
        <div className="flex justify-between gap-2 text-xs">
          <span className="text-subtle-foreground">{block.label}</span>
          <span className={block.mono ? 'font-mono text-foreground/90' : 'text-foreground/90'}>
            {block.value}
          </span>
        </div>
      )
    case 'badge':
      return (
        <Badge
          pill
          tone={
            block.tone === 'destructive'
              ? 'destructive'
              : block.tone === 'success'
                ? 'success'
                : block.tone === 'warning'
                  ? 'warning'
                  : 'neutral'
          }
        >
          {block.label}
        </Badge>
      )
    case 'divider':
      return <hr className="border-border/70" />
    case 'link_button': {
      const safe = safeHref(block.url)
      if (!safe) return null
      return (
        <a
          href={safe}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary-text hover:underline"
        >
          <ExternalLink className="h-3 w-3" />
          {block.label}
        </a>
      )
    }
    case 'action_button':
      return null
  }
}

function LiveCard({
  card,
  workspaceId,
  conversationId,
  onRefresh
}: {
  card: LiveCardResultDto
  workspaceId: string
  conversationId: string
  onRefresh: () => void
}) {
  const { t } = useLingui()
  const [confirmAction, setConfirmAction] = useState<Extract<
    LiveCardBlock,
    { type: 'action_button' }
  > | null>(null)
  const [isRunning, setIsRunning] = useState(false)

  async function executeAction(block: Extract<LiveCardBlock, { type: 'action_button' }>) {
    setIsRunning(true)
    try {
      await performLiveCardAction(
        workspaceId,
        card.endpointId,
        conversationId,
        block.action,
        block.payload
      )
      toast.success(t`Action completed`, block.label)
      onRefresh()
    } catch (error) {
      toast.error(t`Action failed`, error instanceof Error ? error.message : t`Request failed`)
    } finally {
      setIsRunning(false)
    }
  }

  return (
    <div className="rounded-xl border border-border/80 bg-card p-3 surface-elevated">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="truncate text-xs font-semibold text-foreground">
          {card.title ?? card.endpointName}
        </p>
        <Badge
          dot
          pill
          tone={
            card.status === 'ok'
              ? 'success'
              : card.status === 'stale' || card.status === 'timeout'
                ? 'warning'
                : 'destructive'
          }
        >
          {card.status}
        </Badge>
      </div>
      <div className="space-y-2">
        {card.blocks.map((block) =>
          block.type === 'action_button' ? (
            <Button
              key={JSON.stringify(block)}
              size="xs"
              variant="secondary"
              disabled={isRunning}
              onClick={() => {
                if (block.confirm) {
                  setConfirmAction(block)
                  return
                }
                void executeAction(block)
              }}
            >
              {block.label}
            </Button>
          ) : (
            <LiveBlock key={JSON.stringify(block)} block={block} />
          )
        )}
      </div>
      {card.error ? <p className="mt-2 type-caption text-destructive">{card.error}</p> : null}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction) void executeAction(confirmAction)
        }}
        title={confirmAction?.label ?? t`Confirm action`}
        description={confirmAction?.confirm ?? t`Are you sure you want to perform this action?`}
        confirmLabel={
          confirmAction?.label ??
          t({ message: 'Confirm', comment: 'Default confirmation button label' })
        }
        tone="primary"
        isPending={isRunning}
      />
    </div>
  )
}

export function LiveCustomerCards({
  workspaceId,
  conversationId
}: {
  workspaceId: string
  conversationId: string
}) {
  const { t } = useLingui()
  const [cards, setCards] = useState<LiveCardResultDto[]>([])
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: version is an intentional manual refresh counter.
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    // The sidebar renders immediately; remote card latency is isolated behind this async effect.
    fetchLiveCards(workspaceId, conversationId)
      .then((result) => {
        if (!cancelled) setCards(result.cards)
      })
      .catch(() => {
        if (!cancelled) setCards([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, conversationId, version])

  if (loading) {
    return (
      <section className="space-y-2">
        <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
          <Trans>Live Customer Cards</Trans>
        </p>
        <div className="rounded-xl border border-border/80 bg-card p-3 space-y-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      </section>
    )
  }
  if (!cards.length) return null

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
          <Trans>Live Customer Cards</Trans>
        </p>
        <button
          type="button"
          onClick={() => setVersion((value) => value + 1)}
          aria-label={t`Refresh live cards`}
          className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshCw className="h-3 w-3" />
        </button>
      </div>
      {cards.map((card) => (
        <LiveCard
          key={card.endpointId}
          card={card}
          workspaceId={workspaceId}
          conversationId={conversationId}
          onRefresh={() => setVersion((value) => value + 1)}
        />
      ))}
    </section>
  )
}
