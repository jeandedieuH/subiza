import type { EnterpriseInterest } from '@/stores/modal-store'

export interface PricingTier {
  id: 'free' | 'growth' | 'scale' | 'enterprise'
  name: string
  tagline: string
  ctaLabel: string
  ctaPlanQuery?: string | undefined
  contactInterest?: EnterpriseInterest | undefined
  highlighted?: boolean | undefined
  features: ReadonlyArray<string>
}

export interface ComparisonRow {
  feature: string
  selfHosted: string | boolean
  free: string | boolean
  growth: string | boolean
  scale: string | boolean
  enterprise: string | boolean
}

export interface ComparisonGroup {
  title: string
  rows: ReadonlyArray<ComparisonRow>
}

export interface FaqItem {
  id: string
  question: string
  answer: string
}

export const CLOUD_TIERS: ReadonlyArray<PricingTier> = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'For a founder or very small team starting live chat.',
    ctaLabel: 'Start free',
    ctaPlanQuery: 'free',
    features: [
      '2 team members',
      '300 conversations each month',
      'Manual live chat only',
      'No AI, email, help center, integrations, or workflows'
    ]
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'For a growing team moving beyond chat-only support.',
    highlighted: true,
    ctaLabel: 'Start with Growth',
    ctaPlanQuery: 'growth',
    features: [
      'Unlimited team members',
      '5,000 conversations each month',
      'Email, workflows, AI, help center, and integrations',
      '1,000 managed AI credits each month'
    ]
  },
  {
    id: 'scale',
    name: 'Scale',
    tagline: 'For high-volume support across more customer channels.',
    ctaLabel: 'Start with Scale',
    ctaPlanQuery: 'scale',
    features: [
      'Unlimited team members',
      '25,000 conversations each month',
      'WhatsApp, private portals, and white-label branding',
      '4,000 managed AI credits each month'
    ]
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'For teams evaluating access control and rollout needs.',
    ctaLabel: 'Talk to sales',
    contactInterest: 'Subiza Cloud Enterprise',
    features: [
      'Cloud or self-hosted deployment',
      'Single sign-on with SAML or OIDC',
      'Custom roles and private help centers',
      'Migration and rollout planning'
    ]
  }
]

export const SELF_HOSTED_TIER = {
  badge: 'Apache-2.0 core',
  title: 'Self-host the core without seat or conversation limits',
  description:
    'Run Subiza on infrastructure you control. Your team is responsible for hosting, backups, updates, monitoring, email delivery, and any AI provider costs.',
  command: 'docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d',
  eeNote: 'Need enterprise access controls while self-hosting?'
} as const

export const CALCULATOR_DEFAULTS = {
  seats: 12,
  resolutions: 2000,
  legacyPerSeatMonthly: 74,
  legacyPerResolutionUsd: 0.99,
  fastFrontierCostPerRes: 0.004,
  highReasoningCostPerRes: 0.015
} as const

export interface SavingsInput {
  seats: number
  resolutions: number
  modelTier: 'fast' | 'reasoning'
}

export interface SavingsResult {
  recommendedPlanName: 'Growth' | 'Scale'
  subizaBaseMonthly: number
  byokAiMonthly: number
  subizaTotalMonthly: number
  legacyTotalMonthly: number
  monthlySavings: number
  annualSavings: number
}

/**
 * Pure savings estimator contrasting flat workspace + raw BYOK rates against
 * typical per-seat ($74/seat) + per-AI-resolution ($0.99/res) SaaS billing.
 */
export function calculateSavings({ seats, resolutions, modelTier }: SavingsInput): SavingsResult {
  const safeSeats = Math.max(1, Math.round(seats))
  const safeResolutions = Math.max(0, Math.round(resolutions))

  const recommendedPlanName: 'Growth' | 'Scale' = safeResolutions > 5000 ? 'Scale' : 'Growth'
  const subizaBaseMonthly = recommendedPlanName === 'Scale' ? 129 : 39

  const costPerRes =
    modelTier === 'fast'
      ? CALCULATOR_DEFAULTS.fastFrontierCostPerRes
      : CALCULATOR_DEFAULTS.highReasoningCostPerRes

  const byokAiMonthly = Math.round(safeResolutions * costPerRes)
  const subizaTotalMonthly = subizaBaseMonthly + byokAiMonthly

  const legacyTotalMonthly = Math.round(
    safeSeats * CALCULATOR_DEFAULTS.legacyPerSeatMonthly +
      safeResolutions * CALCULATOR_DEFAULTS.legacyPerResolutionUsd
  )

  const monthlySavings = Math.max(0, legacyTotalMonthly - subizaTotalMonthly)
  const annualSavings = monthlySavings * 12

  return {
    recommendedPlanName,
    subizaBaseMonthly,
    byokAiMonthly,
    subizaTotalMonthly,
    legacyTotalMonthly,
    monthlySavings,
    annualSavings
  }
}

export const COMPARISON_GROUPS: ReadonlyArray<ComparisonGroup> = [
  {
    title: 'Team and volume',
    rows: [
      {
        feature: 'Team members',
        selfHosted: 'Unlimited',
        free: '2',
        growth: 'Unlimited',
        scale: 'Unlimited',
        enterprise: 'Discuss'
      },
      {
        feature: 'Monthly conversations',
        selfHosted: 'Unlimited',
        free: '300',
        growth: '5,000',
        scale: '25,000',
        enterprise: 'Discuss'
      },
      {
        feature: 'Managed AI credits',
        selfHosted: false,
        free: false,
        growth: '1,000',
        scale: '4,000',
        enterprise: 'Discuss'
      }
    ]
  },
  {
    title: 'Customer channels',
    rows: [
      {
        feature: 'Live chat widget',
        selfHosted: true,
        free: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Email support',
        selfHosted: true,
        free: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Slack, Discord, and integrations',
        selfHosted: true,
        free: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'WhatsApp',
        selfHosted: true,
        free: false,
        growth: false,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Knowledge and workflow',
    rows: [
      {
        feature: 'Help center',
        selfHosted: true,
        free: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Automation workflows',
        selfHosted: true,
        free: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'AI drafting and reviewed actions',
        selfHosted: true,
        free: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Private help portals',
        selfHosted: true,
        free: false,
        growth: false,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Access and operation',
    rows: [
      {
        feature: 'Managed hosting',
        selfHosted: false,
        free: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Your infrastructure responsibility',
        selfHosted: true,
        free: false,
        growth: false,
        scale: false,
        enterprise: 'Optional'
      },
      {
        feature: 'SAML or OIDC single sign-on',
        selfHosted: 'Enterprise',
        free: false,
        growth: false,
        scale: false,
        enterprise: true
      },
      {
        feature: 'Custom roles',
        selfHosted: 'Enterprise',
        free: false,
        growth: false,
        scale: false,
        enterprise: true
      }
    ]
  }
]

export const CLOUD_VS_SELFHOST_CARDS = [
  {
    eyebrow: 'Managed Cloud',
    title: 'Choose Cloud when you want us to run the service',
    points: [
      'Create a workspace without provisioning servers',
      'Flat monthly workspace pricing on paid plans',
      'Managed AI credits are available on Growth and Scale',
      'A managed path for teams that do not want maintenance work'
    ]
  },
  {
    eyebrow: 'Apache-2.0 self-hosted',
    title: 'Choose self-hosted when infrastructure control matters',
    points: [
      'No agent or conversation limits in the open core',
      'Keep application data in infrastructure your team operates',
      'You own backups, updates, monitoring, email, and AI provider costs',
      'Discuss Enterprise access controls as a separate paid add-on'
    ]
  }
] as const

export const PRICING_FAQS: ReadonlyArray<FaqItem> = [
  {
    id: 'flat-pricing',
    question: 'Do paid Cloud plans charge per teammate?',
    answer:
      'No. Growth and Scale are flat monthly workspace prices with unlimited team members. Your cost is tied to the plan and usage allowance rather than a per-seat license.'
  },
  {
    id: 'free-limits',
    question: 'What does Cloud Free include?',
    answer:
      'Cloud Free covers manual live chat for two people and up to 300 conversations per month. Email, automation, AI, help center, integrations, and WhatsApp depend on the paid plan.'
  },
  {
    id: 'ai-credits',
    question: 'What are managed AI credits?',
    answer:
      'Managed credits let a Cloud workspace use AI without configuring its own provider account. Growth includes 1,000 credits per month and Scale includes 4,000. Teams can also use their own AI provider keys where supported.'
  },
  {
    id: 'self-host-cost',
    question: 'Is self-hosting really free?',
    answer:
      'The Apache-2.0 core has no Subiza license fee, agent limit, or conversation limit. It is not operationally free: you pay for servers, databases, backups, email delivery, monitoring, and any AI provider usage.'
  },
  {
    id: 'enterprise',
    question: 'What is Enterprise?',
    answer:
      'Enterprise adds single sign-on and custom roles. Talk to us about rolling it out on Cloud or your own servers.'
  },
  {
    id: 'annual',
    question: 'How does annual billing work?',
    answer:
      'Annual billing shows a monthly-equivalent price, but the full annual amount is billed up front. Growth is $374.40 per year and Scale is $1,238.40 per year.'
  }
]
