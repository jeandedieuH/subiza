/**
 * Cloud billing catalog and entitlement matrix.
 * This module is intentionally dependency-free so both core services and the isolated /ee
 * commercial plugin can enforce the exact same plan boundaries without importing each other.
 */

export const CLOUD_BILLING_PLAN_TIERS = [
  'free',
  'starter',
  'growth',
  'scale',
  'enterprise'
] as const
export type CloudBillingPlanTier = (typeof CLOUD_BILLING_PLAN_TIERS)[number]

export const PAID_SELF_SERVE_PLAN_TIERS = ['starter', 'growth', 'scale'] as const
export type PaidSelfServeTier = (typeof PAID_SELF_SERVE_PLAN_TIERS)[number]

export function isPaidSelfServeTier(value: string | null | undefined): value is PaidSelfServeTier {
  return value === 'starter' || value === 'growth' || value === 'scale'
}

export const BILLING_INTERVALS = ['monthly', 'annual'] as const
export type BillingInterval = (typeof BILLING_INTERVALS)[number]

export const BILLING_PROVIDERS = ['none', 'polar', 'flutterwave', 'manual'] as const
export type BillingProvider = (typeof BILLING_PROVIDERS)[number]

export const PLAN_FEATURE_KEYS = [
  'liveChat',
  'emailChannel',
  'helpCenter',
  'workflows',
  'teamRouting',
  'integrations',
  'aiByok',
  'aiManaged',
  'whatsapp',
  'whiteLabel',
  'privatePortals',
  'customHelpCenterDomain',
  'sso',
  'customRoles'
] as const
export type PlanFeatureKey = (typeof PLAN_FEATURE_KEYS)[number]

export interface CloudPlanSpec {
  tier: CloudBillingPlanTier
  name: string
  monthlyUsd: number
  annualUsd: number
  /** Null means unlimited. */
  seatLimit: number | null
  /** Null means unlimited. */
  monthlyConversationLimit: number | null
  monthlyAiCredits: number
  features: Record<PlanFeatureKey, boolean>
}

const features = (
  overrides: Partial<Record<PlanFeatureKey, boolean>>
): Record<PlanFeatureKey, boolean> => ({
  liveChat: false,
  emailChannel: false,
  helpCenter: false,
  workflows: false,
  teamRouting: false,
  integrations: false,
  aiByok: false,
  aiManaged: false,
  whatsapp: false,
  whiteLabel: false,
  privatePortals: false,
  customHelpCenterDomain: false,
  sso: false,
  customRoles: false,
  ...overrides
})

export const CLOUD_PLAN_CATALOG: Record<CloudBillingPlanTier, CloudPlanSpec> = {
  free: {
    tier: 'free',
    name: 'Free',
    monthlyUsd: 0,
    annualUsd: 0,
    seatLimit: 2,
    monthlyConversationLimit: 300,
    monthlyAiCredits: 0,
    features: features({ liveChat: true })
  },
  starter: {
    tier: 'starter',
    name: 'Starter',
    monthlyUsd: 20,
    annualUsd: 192,
    seatLimit: 5,
    monthlyConversationLimit: 1500,
    monthlyAiCredits: 500,
    features: features({
      liveChat: true,
      emailChannel: true,
      helpCenter: true,
      aiByok: true,
      aiManaged: true
    })
  },
  growth: {
    tier: 'growth',
    name: 'Growth',
    monthlyUsd: 40,
    annualUsd: 384,
    seatLimit: null,
    monthlyConversationLimit: 5000,
    monthlyAiCredits: 1000,
    features: features({
      liveChat: true,
      emailChannel: true,
      helpCenter: true,
      workflows: true,
      integrations: true,
      aiByok: true,
      aiManaged: true,
      whatsapp: true,
      customHelpCenterDomain: true
    })
  },
  scale: {
    tier: 'scale',
    name: 'Scale',
    monthlyUsd: 125,
    annualUsd: 1200,
    seatLimit: null,
    monthlyConversationLimit: 25_000,
    monthlyAiCredits: 4000,
    features: features({
      liveChat: true,
      emailChannel: true,
      helpCenter: true,
      workflows: true,
      teamRouting: true,
      integrations: true,
      aiByok: true,
      aiManaged: true,
      whatsapp: true,
      whiteLabel: true,
      privatePortals: true,
      customHelpCenterDomain: true
    })
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise',
    monthlyUsd: 0,
    annualUsd: 0,
    seatLimit: null,
    monthlyConversationLimit: null,
    monthlyAiCredits: 0,
    features: features({
      liveChat: true,
      emailChannel: true,
      helpCenter: true,
      workflows: true,
      teamRouting: true,
      integrations: true,
      aiByok: true,
      aiManaged: true,
      whatsapp: true,
      whiteLabel: true,
      privatePortals: true,
      customHelpCenterDomain: true,
      sso: true,
      customRoles: true
    })
  }
}

/** 1 credit represents half a cent of estimated upstream/model provider cost. */
export const AI_CREDIT_PROVIDER_COST_USD = 0.005

export function creditsForEstimatedCostUsd(costUsd: number): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 0
  return Math.max(1, Math.ceil(costUsd / AI_CREDIT_PROVIDER_COST_USD))
}

export const AI_CREDIT_TOPUP_PACKS = [
  { credits: 500, priceUsd: 4 },
  { credits: 1000, priceUsd: 10 },
  { credits: 2500, priceUsd: 20 }
] as const
export type AiCreditTopupPackCredits = (typeof AI_CREDIT_TOPUP_PACKS)[number]['credits']

export interface MobileMoneyMarket {
  country: string
  countryCode: string
  currency: 'XOF' | 'XAF' | 'GHS' | 'KES' | 'RWF' | 'TZS' | 'UGX' | 'ZMW'
  chargeType: string
  networks: readonly string[]
}

/**
 * Flutterwave direct-charge market matrix. Network values are intentionally data-driven so
 * marketplace/operator changes can be patched without touching the payment state machine.
 */
export const MOBILE_MONEY_MARKETS: readonly MobileMoneyMarket[] = [
  {
    country: 'Burkina Faso',
    countryCode: 'BF',
    currency: 'XOF',
    chargeType: 'mobile_money_franco',
    networks: ['ORANGEMONEY', 'MOBICASH']
  },
  {
    country: 'Cameroon',
    countryCode: 'CM',
    currency: 'XAF',
    chargeType: 'mobile_money_franco',
    networks: ['MTN', 'ORANGEMONEY']
  },
  {
    country: "Côte d'Ivoire",
    countryCode: 'CI',
    currency: 'XOF',
    chargeType: 'mobile_money_franco',
    networks: ['MTN', 'ORANGEMONEY', 'MOOV', 'WAVE']
  },
  {
    country: 'Senegal',
    countryCode: 'SN',
    currency: 'XOF',
    chargeType: 'mobile_money_franco',
    networks: ['ORANGEMONEY', 'FREEMONEY', 'WAVE']
  },
  {
    country: 'Ghana',
    countryCode: 'GH',
    currency: 'GHS',
    chargeType: 'mobile_money_ghana',
    networks: ['MTN', 'TELECEL', 'AIRTEL', 'TIGO']
  },
  {
    country: 'Kenya',
    countryCode: 'KE',
    currency: 'KES',
    chargeType: 'mpesa',
    networks: ['MPESA']
  },
  {
    country: 'Rwanda',
    countryCode: 'RW',
    currency: 'RWF',
    chargeType: 'mobile_money_rwanda',
    networks: ['MTN', 'AIRTEL']
  },
  {
    country: 'Tanzania',
    countryCode: 'TZ',
    currency: 'TZS',
    chargeType: 'mobile_money_tanzania',
    networks: ['AIRTEL', 'TIGO', 'HALOPESA']
  },
  {
    country: 'Uganda',
    countryCode: 'UG',
    currency: 'UGX',
    chargeType: 'mobile_money_uganda',
    networks: ['MTN', 'AIRTEL']
  },
  {
    country: 'Zambia',
    countryCode: 'ZM',
    currency: 'ZMW',
    chargeType: 'mobile_money_zambia',
    networks: ['MTN', 'AIRTEL', 'ZAMTEL']
  }
] as const

type MobileMoneyCurrency = MobileMoneyMarket['currency']
type CreditPack = (typeof AI_CREDIT_TOPUP_PACKS)[number]

const planPrices: Record<
  MobileMoneyCurrency,
  Record<PaidSelfServeTier, Record<BillingInterval, number>>
> = {
  XOF: {
    starter: { monthly: 12_000, annual: 115_200 },
    growth: { monthly: 24_000, annual: 230_400 },
    scale: { monthly: 75_000, annual: 720_000 }
  },
  XAF: {
    starter: { monthly: 12_000, annual: 115_200 },
    growth: { monthly: 24_000, annual: 230_400 },
    scale: { monthly: 75_000, annual: 720_000 }
  },
  GHS: {
    starter: { monthly: 240, annual: 2_304 },
    growth: { monthly: 480, annual: 4_608 },
    scale: { monthly: 1_500, annual: 14_400 }
  },
  KES: {
    starter: { monthly: 2_600, annual: 24_960 },
    growth: { monthly: 5_200, annual: 49_920 },
    scale: { monthly: 16_250, annual: 156_000 }
  },
  RWF: {
    starter: { monthly: 30_000, annual: 288_000 },
    growth: { monthly: 60_000, annual: 576_000 },
    scale: { monthly: 187_500, annual: 1_800_000 }
  },
  TZS: {
    starter: { monthly: 54_000, annual: 518_400 },
    growth: { monthly: 108_000, annual: 1_036_800 },
    scale: { monthly: 337_500, annual: 3_240_000 }
  },
  UGX: {
    starter: { monthly: 82_000, annual: 787_200 },
    growth: { monthly: 164_000, annual: 1_574_400 },
    scale: { monthly: 512_500, annual: 4_920_000 }
  },
  ZMW: {
    starter: { monthly: 425, annual: 4_080 },
    growth: { monthly: 850, annual: 8_160 },
    scale: { monthly: 2_660, annual: 25_536 }
  }
}

const topupPrices: Record<MobileMoneyCurrency, Record<CreditPack['credits'], number>> = {
  XOF: { 500: 2400, 1000: 6000, 2500: 12_000 },
  XAF: { 500: 2400, 1000: 6000, 2500: 12_000 },
  GHS: { 500: 50, 1000: 120, 2500: 240 },
  KES: { 500: 500, 1000: 1300, 2500: 2600 },
  RWF: { 500: 6000, 1000: 15_000, 2500: 30_000 },
  TZS: { 500: 11_000, 1000: 27_000, 2500: 54_000 },
  UGX: { 500: 16_000, 1000: 41_000, 2500: 82_000 },
  ZMW: { 500: 85, 1000: 210, 2500: 420 }
}

export function getMobileMoneyPlanPrice({
  currency,
  tier,
  interval
}: {
  currency: MobileMoneyCurrency
  tier: PaidSelfServeTier
  interval: BillingInterval
}): number {
  return planPrices[currency][tier][interval]
}

export function getMobileMoneyTopupPrice({
  currency,
  credits
}: {
  currency: MobileMoneyCurrency
  credits: CreditPack['credits']
}): number {
  return topupPrices[currency][credits]
}

export function resolveCloudPlanTier(raw: string | null | undefined): CloudBillingPlanTier {
  return raw === 'starter' || raw === 'growth' || raw === 'scale' || raw === 'enterprise'
    ? raw
    : 'free'
}

export function planHasFeature(tier: CloudBillingPlanTier, feature: PlanFeatureKey): boolean {
  return CLOUD_PLAN_CATALOG[tier].features[feature]
}
