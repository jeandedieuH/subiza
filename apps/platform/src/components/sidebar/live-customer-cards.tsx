import type { LiveCardBlock, LiveCardResultDto } from '@subiza/shared'
import { ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchLiveCards, performLiveCardAction } from '@/lib/api'

function LiveBlock({ block }: { block: LiveCardBlock }) {
  switch (block.type) {
    case 'header':
      return (
        <div>
          <p className="text-xs font-semibold">{block.title}</p>
          {block.subtitle ? (
            <p className="type-caption text-subtle-foreground">{block.subtitle}</p>
          ) : null}
        </div>
      )
    case 'key_value':
      return (
        <div className="flex justify-between gap-2 text-xs">
          <span className="text-subtle-foreground">{block.label}</span>
          <span className={block.mono ? 'font-mono' : ''}>{block.value}</span>
        </div>
      )
    case 'badge':
      return (
        <Badge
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
      return <hr className="border-border" />
    case 'link_button':
      return (
        <a
          href={block.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-primary-text underline"
        >
          <ExternalLink className="h-3 w-3" />
          {block.label}
        </a>
      )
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
  async function runAction(block: Extract<LiveCardBlock, { type: 'action_button' }>) {
    if (block.confirm && !window.confirm(block.confirm)) return
    await performLiveCardAction(
      workspaceId,
      card.endpointId,
      conversationId,
      block.action,
      block.payload
    )
    onRefresh()
  }

  return (
    <div className="rounded-md border border-border bg-muted p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium">{card.title ?? card.endpointName}</p>
        <Badge
          tone={
            card.status === 'ok'
              ? 'success'
              : card.status === 'stale'
                ? 'warning'
                : card.status === 'timeout'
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
              size="sm"
              variant="secondary"
              className="h-7 text-xs"
              onClick={() => void runAction(block)}
            >
              {block.label}
            </Button>
          ) : (
            <LiveBlock key={JSON.stringify(block)} block={block} />
          )
        )}
      </div>
      {card.error ? <p className="mt-2 type-caption text-destructive">{card.error}</p> : null}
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

  if (loading) return <p className="text-xs text-subtle-foreground">Loading live customer cards…</p>
  if (!cards.length) return null

  return (
    <section className="space-y-2">
      <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
        Live Customer Cards
      </p>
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
