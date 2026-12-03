import type { EnterpriseInterest } from '@/stores/modal-store'

export interface PricingTier {
  id: 'starter' | 'growth' | 'scale' | 'enterprise'
  name: string
  tagline: string
  monthlyPrice: number | null
  annualMonthlyPrice: number | null
  highlighted?: boolean | undefined
  ctaLabel: string
  ctaPlanQuery?: string | undefined
  contactInterest?: EnterpriseInterest | undefined
  features: ReadonlyArray<string>
}

export interface ComparisonRow {
  feature: string
  selfHosted: string | boolean
  starter: string | boolean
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
    id: 'starter',
    name: 'Starter',
    tagline: 'For indie founders & early product launches.',
    monthlyPrice: 0,
    annualMonthlyPrice: 0,
    ctaLabel: 'Start Free',
    ctaPlanQuery: 'starter',
    features: [
      'Up to 3 team agents',
      '500 conversations / month',
      '< 15 KB Shadow DOM widget',
      'Bi-directional email + SSR Help Center',
      'BYOK AI + MCP ($0 token markup)',
      '30-day timeline & audit retention'
    ]
  },
  {
    id: 'growth',
    name: 'Growth',
    tagline: 'For shipping B2B SaaS & product engineering teams.',
    monthlyPrice: 39,
    annualMonthlyPrice: 31,
    highlighted: true,
    ctaLabel: 'Start 14-Day Free Trial',
    ctaPlanQuery: 'growth',
    features: [
      'Unlimited team agents ($0/seat)',
      '5,000 conversations / month',
      'Custom Help Center domain + Cloud CDN',
      'Slack Connect, Discord, GitHub & Linear',
      'YAML GitOps workflows, SLAs & Live Cards',
      'BYOK AI ($0 markup) or Managed AI Credits'
    ]
  },
  {
    id: 'scale',
    name: 'Scale',
    tagline: 'For high-volume multi-channel customer operations.',
    monthlyPrice: 129,
    annualMonthlyPrice: 103,
    ctaLabel: 'Start 14-Day Free Trial',
    ctaPlanQuery: 'scale',
    features: [
      'Unlimited team agents ($0/seat)',
      '25,000 conversations / month',
      'WhatsApp Cloud API & Expo Mobile SDK',
      'White-label widget & Help Center',
      'JWT-gated Private B2B Help Portals',
      'Priority support + 2-year retention'
    ]
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Dedicated security governance & custom volume.',
    monthlyPrice: null,
    annualMonthlyPrice: null,
    ctaLabel: 'Talk to Sales',
    contactInterest: 'Subiza Cloud Enterprise',
    features: [
      'Custom conversation volume & SLA',
      'SAML 2.0 / OIDC SSO & SCIM provisioning',
      'Custom granular RBAC permission roles',
      'Immutable SIEM audit log streaming',
      'Dedicated region or private VPC deployment',
      'White-glove Intercom / Chatwoot migration'
    ]
  }
]

export const SELF_HOSTED_TIER = {
  badge: 'APACHE-2.0 OPEN CORE',
  title: 'Self-Host Subiza Free Forever',
  description:
    'Run the complete core platform on your own infrastructure—unlimited seats, unlimited conversations, < 15 KB widget, Dual-Mode Email, Slack, Discord, WhatsApp, SSR Help Center, BYOK AI, Hybrid RAG, MCP, Workflows, and GDPR tools inside two containers (< 350 MB RAM).',
  command: 'docker compose -f deploy/docker-compose.yml up -d',
  eeNote: 'Need Self-Hosted Enterprise (/ee SAML, SCIM, custom RBAC, SIEM, white-label)?'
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
    title: 'Workspace & Scale',
    rows: [
      {
        feature: 'Team Agents / Seats',
        selfHosted: 'Unlimited',
        starter: 'Up to 3',
        growth: 'Unlimited',
        scale: 'Unlimited',
        enterprise: 'Unlimited'
      },
      {
        feature: 'Conversations / Month',
        selfHosted: 'Unlimited',
        starter: '500',
        growth: '5,000',
        scale: '25,000',
        enterprise: 'Custom'
      },
      {
        feature: 'History Retention',
        selfHosted: 'Configurable',
        starter: '30 days',
        growth: '1 year',
        scale: '2 years',
        enterprise: 'Custom / Unlimited'
      },
      {
        feature: 'White-Label (Remove Branding)',
        selfHosted: 'With /ee license',
        starter: false,
        growth: false,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Inbox & Channels',
    rows: [
      {
        feature: '3-Pane Keyboard Inbox + ⌘K',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: '< 15 KB Shadow DOM Widget',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Bi-Directional Email (Webhook + SMTP/IMAP)',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Slack Connect & Discord Bridge',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'GitHub Issues & Linear 2-Way Sync',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'WhatsApp Cloud API & Expo SDK',
        selfHosted: true,
        starter: false,
        growth: false,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'AI, Hybrid RAG & MCP',
    rows: [
      {
        feature: 'BYOK Multi-Provider AI ($0 Markup)',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Optional Managed AI Credits',
        selfHosted: false,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Hybrid RAG (halfvec HNSW + tsvector RRF)',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'MCP Tool Runner + Inline Approvals',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Pre-LLM PII Redaction & Zod Guardrails',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Help Center & Knowledge',
    rows: [
      {
        feature: 'Bun-Native SSR Help Center (< 15 ms)',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Custom Help Center Domain + Auto TLS',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'GitHub Docs Sync & URL Crawler',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Private JWT B2B Help Portals',
        selfHosted: true,
        starter: false,
        growth: false,
        scale: true,
        enterprise: true
      },
      {
        feature: '/llms.txt & Raw .md Routes',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Automation & Developer Platform',
    rows: [
      {
        feature: 'Structured Workflows & YAML GitOps',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Business-Hours SLA Policies',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Live Customer Cards & Standard Webhooks',
        selfHosted: true,
        starter: false,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'Analytics Rollups, CSAT & @subiza/cli',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      }
    ]
  },
  {
    title: 'Security & Enterprise Governance',
    rows: [
      {
        feature: 'Postgres RLS + AES-256-GCM + SSRF Guard',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'MFA, Magic Links & GDPR Export/Erasure',
        selfHosted: true,
        starter: true,
        growth: true,
        scale: true,
        enterprise: true
      },
      {
        feature: 'SAML 2.0 / OIDC SSO & SCIM Provisioning',
        selfHosted: 'With /ee license',
        starter: false,
        growth: false,
        scale: false,
        enterprise: true
      },
      {
        feature: 'Custom Granular RBAC & SIEM Audit Export',
        selfHosted: 'With /ee license',
        starter: false,
        growth: false,
        scale: false,
        enterprise: true
      }
    ]
  }
]

export const CLOUD_VS_SELFHOST_CARDS = [
  {
    eyebrow: 'MANAGED SAAS · PLATFORM.EXAMPLE.COM',
    title: 'Choose Subiza Cloud when you want instant velocity',
    points: [
      'Zero Docker maintenance, managed Postgres 17 + pgvector backups, and rolling zero-downtime upgrades',
      'Global Help Center edge caching & automated Cloudflare for SaaS custom-domain TLS',
      'Optional near-cost Managed AI Credits if you do not want to manage provider API keys',
      'Start free in 60 seconds and upgrade flat tiers with zero per-seat penalties'
    ]
  },
  {
    eyebrow: 'APACHE-2.0 OPEN CORE · YOUR INFRASTRUCTURE',
    title: 'Choose Self-Hosted when you want full sovereignty',
    points: [
      'Strict VPC data residency—customer chats, attachments, and embeddings never leave your servers',
      'Zero monthly SaaS fees on a $5–$10/mo VPS (< 350 MB idle RAM across 2 containers)',
      'Connect local Ollama/vLLM inference and internal MCP servers via SUBIZA_SSRF_ALLOWLIST',
      'Add an optional /ee license key anytime for SAML SSO, SCIM, custom RBAC, and SIEM'
    ]
  }
] as const

export const PRICING_FAQS: ReadonlyArray<FaqItem> = [
  {
    id: 'byok-markup',
    question: 'How does zero-markup BYOK AI work?',
    answer:
      'Enter your API keys for OpenAI, Anthropic, Google Gemini, OpenRouter, or a self-hosted Ollama/vLLM endpoint. Keys are encrypted at rest with tenant-bound AES-256-GCM, and Subiza sends inference calls straight to your chosen provider—never adding a per-token surcharge or $0.99 resolution fee.'
  },
  {
    id: 'managed-credits',
    question: 'What if we prefer not to manage LLM API keys on Subiza Cloud?',
    answer:
      'Growth, Scale, and Enterprise Cloud workspaces can enable optional Managed AI Credits billed at near-cost pass-through rates, giving you multi-model Router/Agent/Copilot routing out of the box with full token cost visibility in every ai_trace drawer.'
  },
  {
    id: 'unlimited-seats',
    question: 'Are seats really unlimited on Growth, Scale, and Self-Hosted?',
    answer:
      'Yes. Customer support improves when product engineers, founders, and success managers can jump into threads freely. Growth, Scale, and Self-Hosted never charge per-seat licensing fees.'
  },
  {
    id: 'cloud-selfhost-migration',
    question: 'Can we migrate between Self-Hosted and Subiza Cloud later?',
    answer:
      'Yes. Both deployments share the exact same PostgreSQL 17 schema, typed public IDs, YAML workflows, and @subiza/cli tooling (`subiza db backup/restore`, `docs push`, `workflows sync`). You can move from self-hosted to Cloud or back without rewriting integrations.'
  },
  {
    id: 'apache-vs-ee',
    question: 'What separates the Apache-2.0 core from the commercial /ee module?',
    answer:
      'Everything teams need to run AI-native customer support—inbox, widget, email, Slack, Discord, WhatsApp, mobile SDK, SSR Help Center, BYOK AI, Hybrid RAG, MCP approvals, workflows, SLAs, and GDPR tooling—is Apache-2.0. Only enterprise governance (SAML 2.0/OIDC SSO, SCIM, custom granular RBAC, SIEM exports, white-label toggle) lives in /ee.'
  },
  {
    id: 'importers',
    question: 'How do we migrate existing threads and KB articles from Intercom or Chatwoot?',
    answer:
      'Subiza includes idempotent pg-boss batch importers for Intercom and Chatwoot APIs/exports covering contacts, conversation timelines, tags, and Help Center articles—preserving timestamps cleanly.'
  },
  {
    id: 'overage',
    question: 'What happens if we exceed our monthly conversation allowance on Cloud?',
    answer:
      'Subiza never drops incoming customer chats or emails. You get a generous burst buffer and clear dashboard alerts so you can upgrade flat tiers when ready without losing a single message.'
  }
]
