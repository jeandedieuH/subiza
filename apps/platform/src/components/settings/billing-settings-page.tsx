import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  type AiCreditLedgerEntryDto,
  type BillingInterval,
  type BillingPlanTier,
  getMobileMoneyPlanPrice,
  getMobileMoneyTopupPrice,
  isPaidSelfServeTier,
  type PaidSelfServeTier,
  type WorkspaceSubscriptionDto
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Coins, CreditCard, ExternalLink, Lock, Smartphone, Sparkles, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell, StatCard } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { i18n } from '@/i18n'
import { buildApiUrl } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

interface MobileMoneyMarketDto {
  country: string
  countryCode: string
  currency: 'XOF' | 'XAF' | 'GHS' | 'KES' | 'RWF' | 'TZS' | 'UGX' | 'ZMW'
  networks: readonly string[]
}

interface PaymentIntentDto {
  id: string
  provider: string
  kind: string
  planTier: string | null
  billingInterval: string | null
  creditPack: number | null
  amount: number
  currency: string
  status: string
  phoneNumberMasked: string | null
  network: string | null
  createdAt: string
  paidAt: string | null
}

interface BillingResponse {
  subscription: WorkspaceSubscriptionDto
  usage: {
    conversationsStarted: number
    overQuotaConversations: number
    conversationLimit: number | null
  }
  plans: Array<{
    tier: BillingPlanTier
    name: string
    monthlyUsd: number
    annualUsd: number
    seatLimit: number | null
    monthlyConversationLimit: number | null
    monthlyAiCredits: number
  }>
  topupPacks: readonly { credits: 500 | 1000 | 2500; priceUsd: number }[]
  mobileMoneyMarkets: readonly MobileMoneyMarketDto[]
  providers: { polarConfigured: boolean; flutterwaveConfigured: boolean }
  paymentIntents: PaymentIntentDto[]
  ledger: AiCreditLedgerEntryDto[]
}

async function fetchBilling(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing`), {
    credentials: 'include'
  })
  if (res.status === 404) return { eeEnabled: false as const, data: null }
  if (!res.ok) {
    const status = res.status
    throw new Error(i18n._(msg`Failed to load billing (${status})`))
  }
  const data = (await res.json()) as BillingResponse
  return { eeEnabled: true as const, data }
}

async function postBilling<T>(workspaceId: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method: 'POST', credentials: 'include' }
  if (body) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/billing${path}`), init)
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    const status = res.status
    throw new Error(err.error ?? i18n._(msg`Billing request failed (${status})`))
  }
  return (await res.json()) as T
}

export function BillingSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()
  const [interval, setInterval] = useState<BillingInterval>('monthly')
  const [countryCode, setCountryCode] = useState('GH')
  const [network, setNetwork] = useState('MTN')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [mobilePurchase, setMobilePurchase] = useState<PaidSelfServeTier | '500' | '1000' | '2500'>(
    'growth'
  )
  const [selectedPlanHint, setSelectedPlanHint] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['ee-billing', workspaceId],
    queryFn: () => fetchBilling(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  // Handle Polar checkout return and ?selectedPlan= hints forwarded from marketing/signup.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const selectedPlan = params.get('selectedPlan')
    const checkoutId = params.get('polar_checkout_id')
    const paymentIntentId = params.get('payment_intent')
    if (selectedPlan && isPaidSelfServeTier(selectedPlan)) {
      setSelectedPlanHint(selectedPlan)
      setMobilePurchase(selectedPlan)
    }
    if (checkoutId || paymentIntentId) {
      toast.success(
        t`Payment received`,
        t`Refreshing your workspace subscription and AI credit balance.`
      )
      void queryClient.invalidateQueries({ queryKey: ['ee-billing', workspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['workspace-entitlements', workspaceId] })
    }
  }, [queryClient, workspaceId, t])

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ee-billing', workspaceId] })
  }

  const polarCheckoutMutation = useMutation({
    mutationFn: async (planTier: PaidSelfServeTier) =>
      postBilling<{ checkoutUrl: string | null }>(workspaceId ?? '', '/checkout/polar', {
        planTier,
        interval
      }),
    onSuccess: (res) => {
      if (res.checkoutUrl) window.location.href = res.checkoutUrl
      else void invalidate()
    },
    onError: (err) => toast.error(t`Card checkout failed`, err.message)
  })

  const polarTopupMutation = useMutation({
    mutationFn: async (credits: 500 | 1000 | 2500) =>
      postBilling<{ checkoutUrl: string | null }>(workspaceId ?? '', '/credits/topup/polar', {
        credits
      }),
    onSuccess: (res) => {
      if (res.checkoutUrl) window.location.href = res.checkoutUrl
    },
    onError: (err) => toast.error(t`Credit checkout failed`, err.message)
  })

  const mobileMoneyMutation = useMutation({
    mutationFn: async () => {
      const market = query.data?.data?.mobileMoneyMarkets.find(
        (item) => item.countryCode === countryCode
      )
      if (!market) throw new Error(t`Choose a supported mobile money country`)
      const base = { countryCode, network, phoneNumber }
      if (isPaidSelfServeTier(mobilePurchase)) {
        return postBilling<{ status: string; message?: string }>(
          workspaceId ?? '',
          '/checkout/mobile-money',
          {
            ...base,
            planTier: mobilePurchase,
            interval
          }
        )
      }
      return postBilling<{ status: string; message?: string }>(
        workspaceId ?? '',
        '/credits/topup/mobile-money',
        {
          ...base,
          credits: Number(mobilePurchase)
        }
      )
    },
    onSuccess: async (res) => {
      toast.success(
        t`Mobile money charge started`,
        res.message ?? t`Approve the prompt on the customer phone.`
      )
      await invalidate()
    },
    onError: (err) => toast.error(t`Mobile money charge failed`, err.message)
  })

  const verifyMutation = useMutation({
    mutationFn: async (intentId: string) =>
      postBilling<PaymentIntentDto>(workspaceId ?? '', `/payment-intents/${intentId}/verify`),
    onSuccess: async (intent) => {
      toast.success(t`Payment status checked`, t`Current status: ${intent.status}`)
      await invalidate()
    },
    onError: (err) => toast.error(t`Payment verification failed`, err.message)
  })

  const portalMutation = useMutation({
    mutationFn: async () => postBilling<{ url: string }>(workspaceId ?? '', '/portal'),
    onSuccess: (res) => {
      window.location.href = res.url
    },
    onError: (err) => toast.error(t`Portal unavailable`, err.message)
  })

  const eeEnabled = query.data?.eeEnabled ?? true
  const data = query.data?.data ?? null
  const isPlatformAdminExempt = data?.subscription.isPlatformAdminExempt ?? false
  const selectedMarket = useMemo(
    () => data?.mobileMoneyMarkets.find((item) => item.countryCode === countryCode) ?? null,
    [data, countryCode]
  )
  const mobilePrice = useMemo(() => {
    if (!selectedMarket) return null
    if (isPaidSelfServeTier(mobilePurchase)) {
      return getMobileMoneyPlanPrice({
        currency: selectedMarket.currency,
        tier: mobilePurchase,
        interval
      })
    }
    return getMobileMoneyTopupPrice({
      currency: selectedMarket.currency,
      credits: Number(mobilePurchase) as 500 | 1000 | 2500
    })
  }, [selectedMarket, mobilePurchase, interval])

  return (
    <PageShell>
      <PageHeader
        title={t`Cloud Billing & AI Credits`}
        description={t`Manage your plan, card payments, African mobile money payments, usage, and Managed AI credits.`}
        badge={
          <Badge pill tone="accent">
            Cloud
          </Badge>
        }
        actions={
          data?.subscription.billingProvider === 'polar' && !isPlatformAdminExempt ? (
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
            title={t`Cloud billing unavailable`}
            description={t`Set SUBIZA_LICENSE_KEY and configure Polar or Flutterwave to enable cloud billing.`}
          />
        ) : data ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label={t`Current Plan`}
                value={
                  isPlatformAdminExempt
                    ? t`Complimentary`
                    : data.subscription.planTier.toUpperCase()
                }
                detail={
                  isPlatformAdminExempt
                    ? t`Internal workspace · enterprise-equivalent access`
                    : data.subscription.status
                }
                icon={<CreditCard className="h-4 w-4 text-primary-text" />}
                accent
              />
              <StatCard
                label={t`Workspace Seats`}
                value={`${data.subscription.seatsUsed} / ${
                  isPlatformAdminExempt ? '∞' : (data.subscription.seatLimit ?? '∞')
                }`}
                detail={t`Active workspace members`}
                icon={<Users className="h-4 w-4" />}
              />
              <StatCard
                label={t`Conversations`}
                value={`${data.usage.conversationsStarted} / ${data.usage.conversationLimit ?? '∞'}`}
                detail={t`This calendar month`}
                icon={<Smartphone className="h-4 w-4" />}
              />
              <StatCard
                label={t`AI Credit Balance`}
                value={
                  isPlatformAdminExempt ? '∞' : data.subscription.aiCreditBalance.toLocaleString()
                }
                detail={
                  isPlatformAdminExempt
                    ? t`Usage is metered, but credits are not consumed`
                    : t`1 credit = $0.005 estimated provider cost`
                }
                icon={<Sparkles className="h-4 w-4 text-primary-text" />}
              />
            </div>

            {data.usage.overQuotaConversations > 0 ? (
              <Card className="border-destructive/50 bg-destructive/5">
                <CardContent className="py-4 text-sm text-foreground">
                  <Trans>
                    {data.usage.overQuotaConversations} conversation(s) are paused because your
                    monthly conversation limit was reached. Upgrade your plan to unlock them
                    immediately.
                  </Trans>
                </CardContent>
              </Card>
            ) : null}

            {selectedPlanHint && data.subscription.planTier !== selectedPlanHint ? (
              <Card className="border-primary/40 bg-primary/5">
                <CardContent className="py-3 text-sm text-foreground">
                  <Trans>
                    Complete checkout below to activate your selected{' '}
                    <span className="font-semibold capitalize">{selectedPlanHint}</span> plan.
                  </Trans>
                </CardContent>
              </Card>
            ) : null}

            {data.subscription.billingProvider === 'flutterwave' &&
            data.subscription.currentPeriodEnd ? (
              <Card className="border-warning/50 bg-warning/5">
                <CardContent className="py-4 text-sm">
                  <Trans>Mobile-money subscriptions do not renew automatically. Renew before</Trans>{' '}
                  {new Date(data.subscription.currentPeriodEnd).toLocaleDateString()}.
                </CardContent>
              </Card>
            ) : null}

            {isPlatformAdminExempt ? (
              <Card className="border-primary/40 bg-primary/5">
                <CardHeader>
                  <CardTitle>
                    <Trans>Complimentary internal workspace</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>
                      This workspace is owned by a platform administrator and receives
                      enterprise-equivalent access without billing, seat, conversation, or AI credit
                      limits. AI usage is still metered for cost visibility, and safety controls
                      remain active.
                    </Trans>
                  </CardDescription>
                </CardHeader>
              </Card>
            ) : (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>
                      <Trans>Choose a plan</Trans>
                    </CardTitle>
                    <CardDescription>
                      <Trans>
                        Annual billing includes a 20% discount. Paid upgrades by card apply
                        immediately; downgrades apply at the next billing boundary.
                      </Trans>
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={interval === 'monthly' ? 'primary' : 'secondary'}
                        onClick={() => setInterval('monthly')}
                      >
                        <Trans>Monthly</Trans>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={interval === 'annual' ? 'primary' : 'secondary'}
                        onClick={() => setInterval('annual')}
                      >
                        <Trans>Annual · 20% off</Trans>
                      </Button>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
                      {data.plans.map((plan) => {
                        const isCurrent =
                          data.subscription.planTier === plan.tier &&
                          (plan.tier === 'free' ||
                            plan.tier === 'enterprise' ||
                            data.subscription.billingInterval === interval)
                        const isHighlighted = selectedPlanHint === plan.tier && !isCurrent
                        const price = interval === 'annual' ? plan.annualUsd : plan.monthlyUsd
                        const payableTier = isPaidSelfServeTier(plan.tier) ? plan.tier : null
                        return (
                          <Card
                            key={plan.tier}
                            className={
                              isCurrent
                                ? 'border-primary/60'
                                : isHighlighted
                                  ? 'ring-2 ring-primary'
                                  : undefined
                            }
                          >
                            <CardHeader>
                              <div className="flex items-center justify-between">
                                <CardTitle>{plan.name}</CardTitle>
                                {isCurrent ? <Badge tone="success">{t`Current`}</Badge> : null}
                              </div>
                              <CardDescription>
                                {plan.tier === 'enterprise'
                                  ? t`Custom pricing`
                                  : `$${price.toLocaleString()} / ${interval === 'annual' ? t`year` : t`month`}`}
                              </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-3 text-xs text-muted-foreground">
                              <div>
                                {plan.seatLimit ?? '∞'} <Trans>members</Trans>
                              </div>
                              <div>
                                {plan.monthlyConversationLimit?.toLocaleString() ?? '∞'}{' '}
                                <Trans>conversations / month</Trans>
                              </div>
                              <div>
                                {plan.monthlyAiCredits.toLocaleString()}{' '}
                                <Trans>included AI credits / month</Trans>
                              </div>
                              {payableTier ? (
                                <Button
                                  type="button"
                                  variant={isCurrent ? 'secondary' : 'primary'}
                                  size="sm"
                                  className="w-full"
                                  disabled={
                                    isCurrent ||
                                    !data.providers.polarConfigured ||
                                    polarCheckoutMutation.isPending
                                  }
                                  onClick={() => polarCheckoutMutation.mutate(payableTier)}
                                >
                                  {isCurrent ? (
                                    <Trans>Active Plan</Trans>
                                  ) : (
                                    <Trans>Pay by card</Trans>
                                  )}
                                </Button>
                              ) : plan.tier === 'enterprise' ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="w-full"
                                  onClick={() => {
                                    window.location.href = 'mailto:sales@subiza.com'
                                  }}
                                >
                                  <Trans>Contact sales</Trans>
                                </Button>
                              ) : null}
                            </CardContent>
                          </Card>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>

                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Smartphone className="h-4 w-4 text-primary-text" />
                        <Trans>Pay with mobile money</Trans>
                      </CardTitle>
                      <CardDescription>
                        <Trans>
                          Direct Flutterwave mobile-money charge. No webhook is used: Subiza
                          verifies the transaction server-side before fulfillment.
                        </Trans>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>
                            <Trans>Country</Trans>
                          </Label>
                          <Select
                            value={countryCode}
                            onChange={(event) => {
                              const next = event.target.value
                              setCountryCode(next)
                              const market = data.mobileMoneyMarkets.find(
                                (item) => item.countryCode === next
                              )
                              if (market?.networks[0]) setNetwork(market.networks[0])
                            }}
                          >
                            {data.mobileMoneyMarkets.map((market) => (
                              <option key={market.countryCode} value={market.countryCode}>
                                {market.country} · {market.currency}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label>
                            <Trans>Network</Trans>
                          </Label>
                          <Select
                            value={network}
                            onChange={(event) => setNetwork(event.target.value)}
                          >
                            {(selectedMarket?.networks ?? []).map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label>
                          <Trans>Phone number</Trans>
                        </Label>
                        <Input
                          value={phoneNumber}
                          onChange={(event) => setPhoneNumber(event.target.value)}
                          placeholder="+233…"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>
                          <Trans>Purchase</Trans>
                        </Label>
                        <Select
                          value={mobilePurchase}
                          onChange={(event) =>
                            setMobilePurchase(event.target.value as typeof mobilePurchase)
                          }
                        >
                          <option value="starter">{t`Starter plan`}</option>
                          <option value="growth">{t`Growth plan`}</option>
                          <option value="scale">{t`Scale plan`}</option>
                          {data.subscription.planTier !== 'free' ? (
                            <>
                              <option value="500">{t`500 AI credits`}</option>
                              <option value="1000">{t`1,000 AI credits`}</option>
                              <option value="2500">{t`2,500 AI credits`}</option>
                            </>
                          ) : null}
                        </Select>
                      </div>
                      <Button
                        type="button"
                        className="w-full"
                        disabled={
                          !data.providers.flutterwaveConfigured ||
                          !phoneNumber.trim() ||
                          mobileMoneyMutation.isPending
                        }
                        onClick={() => mobileMoneyMutation.mutate()}
                      >
                        <Trans>Charge</Trans> {mobilePrice?.toLocaleString()}{' '}
                        {selectedMarket?.currency}
                      </Button>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Coins className="h-4 w-4 text-primary-text" />
                        <Trans>AI credit top-ups</Trans>
                      </CardTitle>
                      <CardDescription>
                        <Trans>
                          Top-up credits expire after 12 months. Monthly included credits do not
                          roll over.
                        </Trans>
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {data.subscription.planTier === 'free' ? (
                        <p className="text-xs text-muted-foreground">
                          <Trans>
                            Upgrade to Starter or higher before purchasing AI credit top-ups.
                          </Trans>
                        </p>
                      ) : null}
                      <div className="grid gap-3 sm:grid-cols-3">
                        {data.topupPacks.map((pack) => (
                          <div key={pack.credits} className="rounded-lg border p-3 text-center">
                            <div className="font-semibold">{pack.credits.toLocaleString()}</div>
                            <div className="text-xs text-muted-foreground">${pack.priceUsd}</div>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="mt-3 w-full"
                              disabled={
                                data.subscription.planTier === 'free' ||
                                !data.providers.polarConfigured ||
                                polarTopupMutation.isPending
                              }
                              onClick={() => polarTopupMutation.mutate(pack.credits)}
                            >
                              <Trans>Buy by card</Trans>
                            </Button>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>
                    <Trans>Recent payments</Trans>
                  </CardTitle>
                  <CardDescription>
                    <Trans>
                      Mobile-money payments can be checked manually; reconciliation also retries
                      pending transactions server-side.
                    </Trans>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.paymentIntents.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      <Trans>No payments yet.</Trans>
                    </p>
                  ) : null}
                  {data.paymentIntents.map((intent) => (
                    <div
                      key={intent.id}
                      className="flex items-center justify-between gap-3 rounded-lg border p-3 text-xs"
                    >
                      <div>
                        <div className="font-medium">
                          {intent.kind === 'plan_subscription'
                            ? intent.planTier
                            : t`${intent.creditPack} credits`}{' '}
                          · {intent.amount.toLocaleString()} {intent.currency}
                        </div>
                        <div className="text-muted-foreground">
                          {intent.provider} · {new Date(intent.createdAt).toLocaleString()}{' '}
                          {intent.phoneNumberMasked ? `· ${intent.phoneNumberMasked}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          tone={
                            intent.status === 'succeeded'
                              ? 'success'
                              : intent.status === 'failed'
                                ? 'destructive'
                                : 'warning'
                          }
                        >
                          {intent.status}
                        </Badge>
                        {intent.provider === 'flutterwave' &&
                        intent.status !== 'succeeded' &&
                        intent.status !== 'failed' ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="secondary"
                            disabled={verifyMutation.isPending}
                            onClick={() => verifyMutation.mutate(intent.id)}
                          >
                            <Trans>Check</Trans>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>
                    <Trans>Credit ledger</Trans>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.ledger.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between border-b py-2 text-xs last:border-0"
                    >
                      <div>
                        <div className="font-medium">{entry.reason}</div>
                        <div className="text-muted-foreground">
                          {new Date(entry.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <span className={entry.delta >= 0 ? 'text-success' : 'text-danger'}>
                        {entry.delta >= 0 ? '+' : ''}
                        {entry.delta}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </PageContent>
    </PageShell>
  )
}
