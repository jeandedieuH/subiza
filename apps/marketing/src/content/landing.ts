export interface MetricItem {
  value: string
  label: string
  detail: string
}

export interface BentoPillar {
  id: 'inbox' | 'mcp' | 'byok' | 'widget' | 'channels' | 'help-center'
  spanClass: string
  eyebrow: string
  title: string
  description: string
  highlights: ReadonlyArray<string>
}

export interface SecurityItem {
  eyebrow: string
  title: string
  description: string
}

export const HERO_CONTENT = {
  eyebrow: 'APACHE-2.0 OPEN CORE · MANAGED CLOUD & SELF-HOSTED',
  headline: 'Customer support engineered for speed, AI transparency, and zero lock-in.',
  subheadline:
    'Linear-grade inbox speed, a < 16 KB Shadow DOM widget, zero-markup BYOK + MCP agentic AI, and a two-container Postgres stack. Launch on Subiza Cloud or self-host with Docker Compose.',
  primaryCta: 'Start Free on Cloud',
  secondaryCta: 'Self-Host with Docker',
  dockerCommand: 'docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d',
  trustItems: [
    'No per-seat tax',
    '$0 AI token markup',
    'Two-container footprint',
    'PostgreSQL 19 + pgvector'
  ]
} as const

export const METRICS_STRIP_ITEMS: ReadonlyArray<MetricItem> = [
  {
    value: '< 16 KB',
    label: 'Gzipped web widget',
    detail: 'CI-enforced bundle budget'
  },
  {
    value: '< 50 ms',
    label: 'Target p95 API & WS ingestion',
    detail: 'Engineering target · optimistic inbox triage'
  },
  {
    value: '< 20 ms',
    label: 'Target hybrid RAG retrieval',
    detail: 'Engineering target · pgvector + tsvector RRF'
  },
  {
    value: '< 350 MB',
    label: 'Target self-hosted idle RAM',
    detail: 'Engineering target across 2 containers'
  }
]

export const PILLARS_BENTO_ITEMS: ReadonlyArray<BentoPillar> = [
  {
    id: 'inbox',
    spanClass: 'lg:col-span-7',
    eyebrow: 'PRECISION WORKSPACE',
    title: 'Keyboard-First 3-Pane Inbox',
    description:
      'Built for triage velocity with virtualized threads, optimistic mutations, live viewing/typing presence, and a Tiptap slash-command composer.',
    highlights: ['⌘K Palette', 'J / K Triage', 'E Resolve', 'H Snooze']
  },
  {
    id: 'mcp',
    spanClass: 'lg:col-span-5',
    eyebrow: 'SAFE AUTONOMY',
    title: 'MCP Tool Runner + Guardrails',
    description:
      'Connect Streamable HTTP or SSE MCP servers with per-tool allow, disabled, or inline human approval policies enforced by server-side Zod bounds.',
    highlights: ['auto_allow', 'require_approval', 'Zod arg caps']
  },
  {
    id: 'byok',
    spanClass: 'lg:col-span-5',
    eyebrow: 'ZERO MARKUP AI',
    title: 'BYOK Multi-Model Routing',
    description:
      'Plug in OpenAI, Anthropic, Gemini, OpenRouter, or Ollama/vLLM across Router, Agent, and Copilot tiers with optional pre-LLM PII redaction.',
    highlights: ['3-Tier Routing', 'PII Scrubber', 'Full ai_trace']
  },
  {
    id: 'widget',
    spanClass: 'lg:col-span-7',
    eyebrow: 'HOST-ISOLATED EMBED',
    title: 'Featherweight Widget & Mobile SDKs',
    description:
      'Two-stage zero-dependency Shadow DOM widget using Constructable Stylesheets—zero CSP unsafe-inline conflicts, full RTL, HMAC identity merge, plus React & Expo SDKs.',
    highlights: ['14.0 KB Gzip', 'adoptedStyleSheets', 'HMAC Merge', 'Expo SDK']
  },
  {
    id: 'channels',
    spanClass: 'lg:col-span-6',
    eyebrow: 'UNIFIED TIMELINE',
    title: 'Omnichannel & Engineering Sync',
    description:
      'Every thread lands in one append-only timeline: Webhook/SMTP/IMAP Email, Slack Connect, Discord forums, WhatsApp Cloud API, plus two-way GitHub & Linear issues.',
    highlights: ['Dual-Mode Email', 'Slack Connect', 'GitHub & Linear', 'WhatsApp']
  },
  {
    id: 'help-center',
    spanClass: 'lg:col-span-6',
    eyebrow: 'AI-NATIVE DOCS',
    title: 'Bun-Native SSR Help Center + /llms.txt',
    description:
      'Compiled Markdown with Shiki highlighting designed for sub-15 ms cached TTFB on custom domains, alongside /llms.txt and raw .md endpoints for coding agents.',
    highlights: ['Target < 15 ms TTFB', 'Custom Domains', '/llms.txt', 'GitHub Sync']
  }
]

export const AI_ECONOMICS_CONTENT = {
  eyebrow: 'TRANSPARENT ECONOMICS',
  title: 'Stop paying $0.99 per AI resolution and $89 per seat.',
  description:
    'Legacy helpdesks penalize you twice: once for every engineer who opens a support thread, and again with steep AI token markups. Subiza charges a flat workspace tier on Cloud (or $0 self-hosted) and lets you bring your own LLM keys at raw provider rates.',
  previewAssumption: '15 seats · 2,500 AI resolutions/mo',
  legacyMonthly: '$3,810',
  subizaMonthly: '$54',
  subizaBreakdown: '$39 Growth flat workspace + ~$15 raw BYOK tokens',
  annualSavings: 'Save $45,072 / year'
} as const

export const DEVELOPER_SPOTLIGHT_CONTENT = {
  eyebrow: 'DEVELOPER-FIRST ARCHITECTURE',
  title: 'GitOps workflows, OpenAPI 3.1, and 2-container self-hosting.',
  description:
    'PostgreSQL 19 handles relational state, pgvector halfvec HNSW + tsvector RRF search, pg-boss background jobs, and LISTEN/NOTIFY pub/sub—so single-node deployments need zero Redis or Elasticsearch.',
  bullets: [
    'Version-control deterministic workflows as YAML with the source-available Subiza CLI (`workflows sync`)',
    'Emit Standard Webhooks signed with HMAC-SHA256, exponential retries, and DLQ replay',
    'Scale horizontally without rewrites using `PUBSUB_DRIVER=valkey` and `STORAGE_DRIVER=s3`'
  ]
} as const

export const SECURITY_ITEMS: ReadonlyArray<SecurityItem> = [
  {
    eyebrow: 'DATA ISOLATION',
    title: 'PostgreSQL 19 Row-Level Security',
    description:
      'Non-superuser subiza_app role with FORCE ROW LEVEL SECURITY and transaction-scoped SET LOCAL app.workspace_id on every query.'
  },
  {
    eyebrow: 'SECRETS AT REST',
    title: 'AES-256-GCM Envelope Encryption',
    description:
      'BYOK keys, IMAP/SMTP credentials, and webhook secrets bound to tenant AAD with zero-downtime key rotation support.'
  },
  {
    eyebrow: 'NETWORK SAFETY',
    title: 'Outbound SSRF IP Pinning',
    description:
      'Every MCP, Live Card, webhook, and URL crawler request pre-resolves DNS, blocks private/metadata CIDRs, and pins validated IPs.'
  },
  {
    eyebrow: 'PRIVACY SCRUBBER',
    title: 'Pre-LLM PII Redaction',
    description:
      'Reversibly masks Luhn-validated credit cards, SSNs, bearer tokens, emails, and phones before external BYOK inference.'
  },
  {
    eyebrow: 'COMPLIANCE',
    title: 'One-Click GDPR Export & Erasure',
    description:
      'Generate signed contact archives or cryptographically scrub contact PII while preserving anonymized aggregate rollups.'
  },
  {
    eyebrow: 'ENTERPRISE /EE',
    title: 'SAML 2.0, SCIM & SIEM Audits',
    description:
      'Optional isolated /ee module adds OIDC/SAML SSO, SCIM directory sync, custom granular RBAC, and immutable SIEM exports.'
  }
]

export const FINAL_CTA_CONTENT = {
  headline: 'Ready to replace your bloated helpdesk?',
  subtitle:
    'Launch on Subiza Cloud in 60 seconds with unlimited seats, or spin up the Apache-2.0 stack on your own server.'
} as const
