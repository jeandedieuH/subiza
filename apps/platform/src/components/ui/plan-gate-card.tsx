import { Trans } from '@lingui/react/macro'
import { ArrowUpRight, Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { router } from '@/router'

export interface PlanGateCardProps {
  title: string
  description: string
  requiredPlan: string
  ctaLabel?: string
  ctaHref?: string
  secondaryNote?: string
}

/** Shown when a workspace's current Cloud plan or self-hosted license does not include a feature. */
export function PlanGateCard({
  title,
  description,
  requiredPlan,
  ctaLabel,
  ctaHref = '/settings/billing',
  secondaryNote
}: PlanGateCardProps) {
  function handleNavigate() {
    if (ctaHref.startsWith('mailto:') || ctaHref.startsWith('http')) {
      window.location.href = ctaHref
      return
    }
    void router.navigate({ to: ctaHref as never })
  }

  return (
    <Card className="border-dashed border-border bg-muted/20">
      <CardHeader className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Lock className="h-4 w-4" aria-hidden="true" />
          </span>
          <Badge tone="neutral" className="text-xs font-medium">
            {requiredPlan}
          </Badge>
        </div>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription className="max-w-xl text-sm">{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 pt-0">
        <Button type="button" onClick={handleNavigate} size="sm">
          <span>{ctaLabel ?? <Trans>Upgrade plan</Trans>}</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        {secondaryNote ? <p className="text-xs text-muted-foreground">{secondaryNote}</p> : null}
      </CardContent>
    </Card>
  )
}
