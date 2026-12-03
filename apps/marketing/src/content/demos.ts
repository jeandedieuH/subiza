export interface HeroDemoMessage {
  id: string
  sender: 'contact' | 'ai' | 'agent' | 'note'
  author: string
  timestamp: string
  body: string
  citations?: ReadonlyArray<{ id: string; title: string }> | undefined
}

export interface HeroDemoTrace {
  retrievalMs: number
  model: string
  tokens: number
  costUsd: string
  confidence: string
  chunks: ReadonlyArray<string>
}

export interface HeroDemoThread {
  id: string
  view: 'pending_ai' | 'my_inbox' | 'resolved'
  channel: 'widget' | 'email' | 'slack'
  priority: 'urgent' | 'normal'
  statusLabel: string
  contactName: string
  contactEmail: string
  subject: string
  snippet: string
  relativeTime: string
  presence?: string | undefined
  issueBadge?: { key: string; status: string } | undefined
  customerCard: {
    plan: string
    mrr: string
    region: string
    lastDeploy: string
  }
  messages: ReadonlyArray<HeroDemoMessage>
  mcpApproval?:
    | {
        serverName: string
        toolName: string
        invoiceId: string
        amountUsd: number
        maxAllowedUsd: number
        reason: string
        postApproveReply: string
      }
    | undefined
  aiTrace: HeroDemoTrace
}

export const HERO_INBOX_VIEWS = [
  { id: 'all', label: 'All Open', count: 3 },
  { id: 'pending_ai', label: 'Pending AI', count: 1 },
  { id: 'my_inbox', label: 'My Inbox', count: 1 },
  { id: 'resolved', label: 'AI Resolved', count: 1 }
] as const

export const HERO_DEMO_THREADS: ReadonlyArray<HeroDemoThread> = [
  {
    id: 'conv_mcp_refund',
    view: 'pending_ai',
    channel: 'widget',
    priority: 'urgent',
    statusLabel: 'Awaiting MCP Approval',
    contactName: 'Elena Vance',
    contactEmail: 'elena@northstar.io',
    subject: 'Duplicate charge on #INV-4092',
    snippet: 'Stripe charged our card twice ($48) after upgrading seats...',
    relativeTime: '1m',
    customerCard: {
      plan: 'Growth',
      mrr: '$39/mo',
      region: 'us-east-1',
      lastDeploy: '18m ago'
    },
    messages: [
      {
        id: 'm1',
        sender: 'contact',
        author: 'Elena Vance',
        timestamp: '10:04',
        body: 'Hi team — Stripe charged our card twice for invoice #INV-4092 ($48.00) when we switched billing cycles. Can you refund the duplicate?'
      },
      {
        id: 'm2',
        sender: 'ai',
        author: 'Subiza AI · Support Agent',
        timestamp: '10:04',
        body: 'I verified two identical charges for #INV-4092 via billing lookup (`auto_allow`). Issuing a refund is a mutating MCP action requiring agent approval.',
        citations: [{ id: '1', title: 'Billing & Duplicate Charge Policy' }]
      }
    ],
    mcpApproval: {
      serverName: 'stripe-billing-mcp',
      toolName: 'stripe.create_refund',
      invoiceId: 'INV-4092',
      amountUsd: 48,
      maxAllowedUsd: 100,
      reason: 'duplicate_charge',
      postApproveReply:
        'Done! I have refunded $48.00 back to your Visa ending in 4242 for #INV-4092. Stripe settles refunds within 3–5 business days.'
    },
    aiTrace: {
      retrievalMs: 11,
      model: 'claude-sonnet-4 (BYOK)',
      tokens: 1180,
      costUsd: '$0.0034 ($0 markup)',
      confidence: '0.95',
      chunks: ['kb_billing_refunds#sec-2', 'stripe_mcp_policy#zod-cap']
    }
  },
  {
    id: 'conv_rag_caddy',
    view: 'resolved',
    channel: 'email',
    priority: 'normal',
    statusLabel: 'AI Resolved',
    contactName: 'David Park',
    contactEmail: 'dpark@lattice.build',
    subject: 'Custom domain TLS + ERR_RLS_401',
    snippet: 'Solved: Caddy ask endpoint + SET LOCAL app.workspace_id',
    relativeTime: '9m',
    customerCard: {
      plan: 'Scale',
      mrr: '$129/mo',
      region: 'eu-central-1',
      lastDeploy: '42m ago'
    },
    messages: [
      {
        id: 'm3',
        sender: 'contact',
        author: 'David Park',
        timestamp: '09:55',
        body: 'We mapped help.lattice.build to Caddy and see ERR_RLS_401 on custom domain ask checks. How do we verify our workspace hostname?'
      },
      {
        id: 'm4',
        sender: 'ai',
        author: 'Subiza AI · Autonomous',
        timestamp: '09:55',
        body: 'Save `help.lattice.build` under Workspace → Help Center → Custom Domain so Caddy’s `on_demand_tls` ask probe receives HTTP 200. `ERR_RLS_401` triggers when the DB role connects without `withWorkspace()` setting `app.workspace_id`.',
        citations: [
          { id: '1', title: 'Custom Domains & Caddy TLS' },
          { id: '2', title: 'ERR_RLS_401 Troubleshooting' }
        ]
      }
    ],
    aiTrace: {
      retrievalMs: 14,
      model: 'gemini-2.5-flash (BYOK)',
      tokens: 1420,
      costUsd: '$0.0008 ($0 markup)',
      confidence: '0.96',
      chunks: ['kb_caddy_tls#ask-endpoint', 'kb_rls_errors#err-rls-401']
    }
  },
  {
    id: 'conv_slack_linear',
    view: 'my_inbox',
    channel: 'slack',
    priority: 'urgent',
    statusLabel: 'Open · Escalated',
    contactName: 'Marcus Reid',
    contactEmail: 'marcus@kestrel.ai',
    subject: 'Webhook retry jitter on DLQ replay',
    snippet: '@alex verified exponential backoff header signatures...',
    relativeTime: '14m',
    presence: 'Maya is viewing',
    issueBadge: { key: 'ENG-418', status: 'In Progress' },
    customerCard: {
      plan: 'Enterprise /ee',
      mrr: 'Custom',
      region: 'us-west-2',
      lastDeploy: '6m ago'
    },
    messages: [
      {
        id: 'm5',
        sender: 'contact',
        author: 'Marcus Reid (#ext-kestrel)',
        timestamp: '09:49',
        body: 'We replayed 12 DLQ webhooks after our staging downtime—can you confirm `webhook-timestamp` updates on manual replay?'
      },
      {
        id: 'm6',
        sender: 'note',
        author: 'Maya Lin · Internal Note',
        timestamp: '09:51',
        body: '@alex linked ENG-418 to track Standard Webhooks replay timestamp re-signing. Keep Marcus updated before standup.'
      },
      {
        id: 'm7',
        sender: 'agent',
        author: 'Alex Rivera',
        timestamp: '09:52',
        body: 'Confirmed—manual DLQ replays regenerate both `webhook-timestamp` and `webhook-signature` so strict 5-minute replay windows pass cleanly.'
      }
    ],
    aiTrace: {
      retrievalMs: 16,
      model: 'gpt-4o-mini (Router)',
      tokens: 640,
      costUsd: '$0.0004 ($0 markup)',
      confidence: '0.89',
      chunks: ['kb_standard_webhooks#dlq-replay']
    }
  }
]

export interface DeveloperCodeTab {
  id: 'docker' | 'workflow' | 'react' | 'live-card'
  label: string
  filename: string
  language: string
  code: string
}

export const DEVELOPER_CODE_TABS: ReadonlyArray<DeveloperCodeTab> = [
  {
    id: 'docker',
    label: 'docker-compose.yml',
    filename: 'deploy/docker-compose.yml',
    language: 'yaml',
    code: `# Full self-hosted stack in 2 containers (< 350 MB idle RAM)
services:
  subiza-app:
    image: ghcr.io/subiza/subiza:latest
    ports: ["3000:3000"]
    environment:
      DATABASE_URL: postgres://subiza_app:\${DB_PASS}@subiza-db:5432/subiza
      AUTO_MIGRATE: "true"
      SUBIZA_ENCRYPTION_KEY: \${SUBIZA_ENCRYPTION_KEY}
    volumes:
      - subiza_uploads:/data/uploads

  subiza-db:
    image: pgvector/pgvector:pg17
    environment:
      POSTGRES_DB: subiza
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: \${DB_ADMIN_PASS}`
  },
  {
    id: 'workflow',
    label: 'workflow.yaml',
    filename: 'workflows/enterprise-escalation.yaml',
    language: 'yaml',
    code: `# Version-controlled via: subiza workflows sync
version: 1
name: "Enterprise Urgent Escalation"
enabled: true
trigger: "conversation.created"
conditions:
  all:
    - field: "contact.attributes.plan"
      op: "equals"
      value: "enterprise"
    - any:
        - field: "ai.sentiment"
          op: "equals"
          value: "negative"
        - field: "conversation.priority"
          op: "in"
          value: ["urgent", "high"]
actions:
  - type: "assign_team"
    team_slug: "tier-2-engineering"
    strategy: "load_balanced"
  - type: "send_slack_alert"
    channel: "#support-escalations"`
  },
  {
    id: 'react',
    label: 'embed.tsx',
    filename: 'src/app/layout.tsx',
    language: 'tsx',
    code: `import { SubizaProvider, useSubiza } from '@subiza/react'

export function SupportShell({ user, hmacSignature, children }) {
  return (
    <SubizaProvider
      workspaceId="ws_01J9X7K2..."
      apiUrl="https://platform.example.com"
      brandColor="#D6A829"
      userId={user.id}
      userHash={hmacSignature} // HMAC-SHA256 verified server-side
      email={user.email}
    >
      {children}
    </SubizaProvider>
  )
}`
  },
  {
    id: 'live-card',
    label: 'live-card.json',
    filename: 'POST /internal/subiza-customer-card',
    language: 'json',
    code: `{
  "blocks": [
    { "type": "header", "title": "Acme Cloud Billing" },
    { "type": "badge", "label": "Scale Plan", "tone": "success" },
    {
      "type": "key_value",
      "items": [
        { "label": "Workspace MRR", "value": "$129.00" },
        { "label": "Region", "value": "eu-central-1" },
        { "label": "Last Deploy", "value": "v2.14.0 (12m ago)" }
      ]
    },
    { "type": "divider" },
    { "type": "link_button", "label": "Open in Stripe", "url": "https://dashboard.stripe.com/..." }
  ]
}`
  }
]

export interface WidgetSwatch {
  name: string
  hex: string
}

export const WIDGET_PLAYGROUND_SWATCHES: ReadonlyArray<WidgetSwatch> = [
  { name: 'Subiza Gold', hex: '#D6A829' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Cobalt', hex: '#1D4ED8' },
  { name: 'Crimson', hex: '#DC2626' },
  { name: 'Obsidian', hex: '#27272A' }
]

export interface WidgetLocalePreset {
  id: 'en' | 'fr' | 'ar'
  label: string
  dir: 'ltr' | 'rtl'
  teamTitle: string
  greeting: string
  placeholder: string
  quickReplies: ReadonlyArray<string>
}

export const WIDGET_PLAYGROUND_LOCALES: ReadonlyArray<WidgetLocalePreset> = [
  {
    id: 'en',
    label: 'English (LTR)',
    dir: 'ltr',
    teamTitle: 'Subiza Support',
    greeting: 'Ask about docs, billing, or API setup—our AI and engineers reply in seconds.',
    placeholder: 'Type a message...',
    quickReplies: ['Custom domain TLS', 'Check invoice status']
  },
  {
    id: 'fr',
    label: 'Français (LTR)',
    dir: 'ltr',
    teamTitle: 'Support Subiza',
    greeting: 'Posez vos questions sur la documentation ou votre compte—réponse instantanée.',
    placeholder: 'Écrivez votre message...',
    quickReplies: ['Domaine personnalisé', 'Statut de facturation']
  },
  {
    id: 'ar',
    label: 'العربية (RTL)',
    dir: 'rtl',
    teamTitle: 'دعم سوبيزا',
    greeting:
      'اسأل عن التوثيق أو الفوترة أو إعداد API — يجيب الذكاء الاصطناعي والمهندسون خلال ثوانٍ.',
    placeholder: 'اكتب رسالتك هنا...',
    quickReplies: ['إعداد النطاق المخصص', 'حالة الفاتورة']
  }
]

export const WIDGET_PAYLOAD_COMPARISON = [
  { name: 'Subiza Shadow DOM Widget', sizeKb: 14.0, note: '2.6 KB loader + 11.4 KB lazy chat' },
  { name: 'Legacy Support Widget A', sizeKb: 385, note: 'Monolithic iframe + vendor bundle' },
  { name: 'Legacy Support Widget B', sizeKb: 510, note: 'Heavy React + telemetry runtime' }
] as const

export interface AiPlaygroundScenario {
  id: 'autonomous' | 'copilot' | 'mcp'
  label: string
  modelTier: string
  rrfMs: number
  confidence: number
  rawPrompt: string
  redactedPrompt: string
  outputSummary: string
  citation: string
}

export const AI_MCP_SCENARIOS: ReadonlyArray<AiPlaygroundScenario> = [
  {
    id: 'autonomous',
    label: 'Autonomous RAG',
    modelTier: 'Support Agent Tier · claude-sonnet-4 (BYOK)',
    rrfMs: 14,
    confidence: 0.96,
    rawPrompt:
      'Account jane@acme.dev with key sk_live_99384a keeps getting HTTP 401 when fetching /articles/sso-setup.md.',
    redactedPrompt:
      'Account [EMAIL_1] with key [SECRET_1] keeps getting HTTP 401 when fetching /articles/sso-setup.md.',
    outputSummary:
      'Private Help Center collections require a signed workspace portal JWT in `Authorization: Bearer <token>`. Public articles serve unauthenticated under 15 ms.',
    citation: 'Help Center Access Control · kb_help_center#private-portals'
  },
  {
    id: 'copilot',
    label: 'Copilot Draft',
    modelTier: 'Copilot Tier · gpt-4.1 (BYOK)',
    rrfMs: 16,
    confidence: 0.91,
    rawPrompt:
      'Draft an update for card ending 4242 (4242-4242-4242-4242) regarding our EU data residency export.',
    redactedPrompt:
      'Draft an update for card ending 4242 ([CARD_1]) regarding our EU data residency export.',
    outputSummary:
      'Prepared internal draft summarizing Postgres RLS tenant isolation (`eu-central-1`) + attached signed JSON GDPR export archive for agent review before sending.',
    citation: 'GDPR Export & EU Isolation · kb_security#gdpr-export'
  },
  {
    id: 'mcp',
    label: 'MCP Tool Approval',
    modelTier: 'Agent + MCP Policy · stripe.create_refund',
    rrfMs: 11,
    confidence: 0.95,
    rawPrompt:
      'Refund duplicate invoice #INV-4092 for customer elena@northstar.io using Stripe MCP.',
    redactedPrompt: 'Refund duplicate invoice #INV-4092 for customer [EMAIL_1] using Stripe MCP.',
    outputSummary:
      'Mutating MCP tool paused on `require_approval`. Test the server-side Zod guardrail (`amountUsd <= 100`) below before executing.',
    citation: 'MCP Guardrail Policy · stripe-billing-mcp#create_refund'
  }
]
