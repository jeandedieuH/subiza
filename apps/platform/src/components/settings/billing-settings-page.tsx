import { Trans, useLingui } from '@lingui/react/macro'
import type {
  AiCreditLedgerEntryDto,
  BillingPlanTier,
  WorkspaceSubscriptionDto
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Coins, CreditCard, ExternalLink, Lock, Sparkles, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { buildApiUrl } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

interface BillingResponse {
  subscription: WorkspaceSubscriptionDto
  plans: Array<{
    tier: BillingPlanTier
    name: string
    monthlyUsdPerSeat: number
    seatLimit: number
    monthlyAiCredits: number
  }>
  topupPack: { credits: number; priceUsd: number }
  stripeConfigured: boolean
  ledger: AiCreditLedgerEntryDto[]
}

async function fetchBilling(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing`), {
    credentials: 'include'
  })
  if (res.status === 404) return { eeEnabled: false as const, data: null }
  if (!res.ok) throw new Error(`Failed to load billing (${res.status})`)
  const data = (await res.json()) as BillingResponse
  return { eeEnabled: true as const, data }
}

export function BillingSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['ee-billing', workspaceId],
    queryFn: () => fetchBilling(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const checkoutMutation = useMutation({
    mutationFn: async (planTier: BillingPlanTier) => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing/checkout`),
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ planTier })
        }
      )
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? 'Could not update plan')
      }
      return (await res.json()) as { mode: 'stripe' | 'direct'; checkoutUrl: string | null }
    },
    onSuccess: async (res) => {
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl
        return
      }
      toast.success(t`Plan updated`)
      await queryClient.invalidateQueries({ queryKey: ['ee-billing', workspaceId] })
    },
    onError: (err) => toast.error(t`Billing update failed`, err.message)
  })

  const topupMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing/credits/topup`),
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packs: 1 })
        }
      )
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? 'Could not purchase AI credits')
      }
      return (await res.json()) as { mode: 'stripe' | 'direct'; checkoutUrl: string | null }
    },
    onSuccess: async (res) => {
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl
        return
      }
      toast.success(t`AI credits added`)
      await queryClient.invalidateQueries({ queryKey: ['ee-billing', workspaceId] })
    },
    onError: (err) => toast.error(t`Top-up failed`, err.message)
  })

  const portalMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing/portal`), {
        method: 'POST',
        credentials: 'include'
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? 'Portal unavailable')
      }
      return (await res.json()) as { url: string }
    },
    onSuccess: (res) => {
      window.location.href = res.url
    },
    onError: (err) => toast.error(t`Portal unavailable`, err.message)
  })

  const eeEnabled = query.data?.eeEnabled ?? true
  const data = query.data?.data ?? null

  return (
    <PageShell>
      <PageHeader
        title={t`Cloud Billing & AI Credits`}
        description={t`Manage workspace plan tier, seat limits, Stripe invoices, and Managed AI credit balance.`}
        badge={
          <Badge pill tone="accent">
            Enterprise /ee
          </Badge>
        }
        actions={
          data?.subscription.stripeCustomerId ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => portalMutation.mutate()}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <Trans>Customer Portal</Trans>
            </Button>
          ) : null
        }
      />

      <PageContent maxWidth="lg">
        {query.isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : !eeEnabled ? (
          <EmptyState
            icon={<Lock className="h-4 w-4" />}
            title={t`Enterprise license required`}
            description={t`Cloud Billing & AI Credits are part of Subiza Enterprise (/ee). Set SUBIZA_LICENSE_KEY to enable this module.`}
          />
        ) : data ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard
                label={t`Current Plan`}
                value={data.subscription.planTier.toUpperCase()}
                detail={data.subscription.status}
                icon={<CreditCard className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label={t`Workspace Seats`}
                value={`${data.subscription.seatsUsed} / ${data.subscription.seatLimit}`}
                detail={t`Active workspace members`}
                icon={<Users className="h-4 w-4" />}
              />
              <StatCard
                label={t`AI Credit Balance`}
                value={data.subscription.aiCreditBalance.toLocaleString()}
                detail={t`Managed AI Gateway credits`}
                icon={<Sparkles className="h-4 w-4 text-primary-text" />}
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {data.plans.map((plan) => {
                const isCurrent = data.subscription.planTier === plan.tier
                return (
                  <Card key={plan.tier} className={isCurrent ? 'border-primary/60' : undefined}>
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <CardTitle>{plan.name}</CardTitle>
                        {isCurrent ? <Badge tone="success">{t`Current`}</Badge> : null}
                      </div>
                      <CardDescription>
                        ${plan.monthlyUsdPerSeat} / {t`seat / mo`}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        <li>
                          {plan.seatLimit} <Trans>seats included</Trans>
                        </li>
                        <li>
                          {plan.monthlyAiCredits.toLocaleString()} <Trans>AI credits / mo</Trans>
                        </li>
                      </ul>
                      <Button
                        type="button"
                        variant={isCurrent ? 'secondary' : 'primary'}
                        size="sm"
                        className="w-full"
                        disabled={isCurrent || checkoutMutation.isPending}
                        onClick={() => checkoutMutation.mutate(plan.tier)}
                      >
                        {isCurrent ? <Trans>Active Plan</Trans> : <Trans>Switch Plan</Trans>}
                      </Button>
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Coins className="h-4 w-4 text-primary-text" />
                    <Trans>On-Demand AI Credit Top-Up</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>
                      Add {data.topupPack.credits.toLocaleString()} Managed AI credits for $
                      {data.topupPack.priceUsd}.
                    </Trans>
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  disabled={topupMutation.isPending}
                  onClick={() => topupMutation.mutate()}
                >
                  <Trans>
                    Buy {data.topupPack.credits.toLocaleString()} Credits ($
                    {data.topupPack.priceUsd})
                  </Trans>
                </Button>
              </CardHeader>
              <CardContent>
                {data.ledger.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans>No credit ledger entries yet.</Trans>
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-border/70 text-muted-foreground">
                          <th className="pb-2 text-start font-medium">
                            <Trans>Date</Trans>
                          </th>
                          <th className="pb-2 text-start font-medium">
                            <Trans>Reason</Trans>
                          </th>
                          <th className="pb-2 text-end font-medium">
                            <Trans>Delta</Trans>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {data.ledger.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2 font-mono text-muted-foreground">
                              {entry.createdAt.slice(0, 10)}
                            </td>
                            <td className="py-2">{entry.reason}</td>
                            <td
                              className={`py-2 text-end font-mono tabular-nums ${
                                entry.delta >= 0 ? 'text-success' : 'text-muted-foreground'
                              }`}
                            >
                              {entry.delta >= 0 ? `+${entry.delta}` : entry.delta}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
