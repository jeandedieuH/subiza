export interface FeatureNavAnchor {
  id: string
  label: string
}

export interface ShortcutItem {
  keys: string
  action: string
  detail: string
  latency: string
}

export interface ChannelCardItem {
  name: string
  badge: string
  description: string
  specs: ReadonlyArray<string>
}

export interface WorkflowApiCardItem {
  eyebrow: string
  title: string
  description: string
  codeHint: string
}

export const FEATURE_SECTIONS_NAV: ReadonlyArray<FeatureNavAnchor> = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'widget', label: 'Widget & SDKs' },
  { id: 'ai-mcp', label: 'AI & MCP' },
  { id: 'channels', label: 'Channels' },
  { id: 'help-center', label: 'Help Center' },
  { id: 'workflows-api', label: 'Workflows & API' },
  { id: 'self-host', label: 'Security & Self-Host' }
]

export const KEYBOARD_SHORTCUTS: ReadonlyArray<ShortcutItem> = [
  {
    keys: '⌘ K',
    action: 'Command Palette',
    detail: 'Jump to views, link GitHub/Linear issues, trigger macros, or switch workspaces.',
    latency: '0 ms local cmdk'
  },
  {
    keys: 'J / K',
    action: 'Next / Previous Thread',
    detail: 'Fly through virtualized 10k+ conversation lists without lifting hands off home row.',
    latency: '60 fps virtual list'
  },
  {
    keys: 'E',
    action: 'Resolve Conversation',
    detail: 'Optimistic status update with instant WebSocket broadcast and optional CSAT trigger.',
    latency: '0 ms optimistic UI'
  },
  {
    keys: 'H',
    action: 'Snooze Thread',
    detail: 'Park until 1h, tomorrow morning, next week, or custom timestamp with auto-wake.',
    latency: '0 ms optimistic UI'
  },
  {
    keys: 'R / N',
    action: 'Public Reply / Internal Note',
    detail: 'Focus Tiptap Rich-Markdown composer in public mode or amber internal @mention mode.',
    latency: 'Draft autosaved'
  },
  {
    keys: 'A / L',
    action: 'Assign Owner / Toggle Labels',
    detail: 'Route to round-robin teams or tag threads instantly from keyboard picker.',
    latency: '0 ms optimistic UI'
  },
  {
    keys: '⌘ Enter',
    action: 'Send Reply (+ Shift & Resolve)',
    detail: 'Publish formatted reply across widget, email, Slack, Discord, or WhatsApp.',
    latency: 'Target < 50 ms p95 ingest'
  },
  {
    keys: '⌘ .',
    action: 'Toggle Context Inspector',
    detail: 'Reveal declarative Live Customer Cards, contact identity graph, and issue links.',
    latency: 'SWR cached card'
  }
]

export const INBOX_CAPABILITIES = [
  {
    title: '3-Pane Precision Split',
    description:
      '240px workspace rail, 340px virtualized conversation list, flexible timeline + Tiptap composer, and 320px collapsible Live Card inspector.'
  },
  {
    title: 'WebSocket Delta Catch-Up',
    description:
      'Every timeline event carries a workspace-monotonic seq_num. Reconnecting clients send lastSeq and receive missed deltas in one batch.'
  },
  {
    title: 'Collision Presence',
    description:
      'Ephemeral heartbeats show "Maya is viewing" or "Alex is typing..." in the conversation header so two agents never send conflicting replies.'
  },
  {
    title: 'Tiptap Slash & Copilot',
    description:
      'Type / to insert canned macros or Help Center articles, @ to mention teammates in private notes, or click AI Draft for high-reasoning suggestions.'
  }
] as const

export const CHANNEL_CARDS: ReadonlyArray<ChannelCardItem> = [
  {
    name: 'Bi-Directional Email',
    badge: 'Webhook + SMTP/IMAP',
    description:
      'Connect Resend, Postmark, Mailgun, AWS SES, Emailit, or Cloudflare Email Workers—or run pure SMTP outbound + IMAP IDLE/polling with zero external services.',
    specs: ['RFC 5322 threading', 'HTML allowlist sanitizer', 'Quote & signature strip']
  },
  {
    name: 'Slack Connect',
    badge: 'Bidirectional Sync',
    description:
      'Map shared customer Slack channels and threads directly into Subiza timelines with synced files and emoji reactions while internal notes stay private.',
    specs: ['Shared channel mapping', 'File & reaction sync', 'Private internal notes']
  },
  {
    name: 'Discord Support Bridge',
    badge: 'Forum Threads',
    description:
      'Automatically turn Discord support forum posts into tracked Subiza conversations and sync replies and resolved states seamlessly.',
    specs: ['Forum-to-thread sync', 'Resolution lock', 'Bot presence']
  },
  {
    name: 'GitHub & Linear Issues',
    badge: '2-Way Engineering',
    description:
      'Link or file GitHub Issues and Linear tickets directly via ⌘K. View live issue badges in the sidebar and auto-notify or reopen when engineering ships.',
    specs: ['Live status badges', 'Auto-reopen hook', '⌘K quick link']
  },
  {
    name: 'WhatsApp Cloud API',
    badge: 'B2C Messaging Pack',
    description:
      'Ingest Meta Cloud webhooks, store customer media securely, enforce 24-hour customer service windows, and send approved template replies.',
    specs: ['Media download', '24h window tracker', 'Template triggers']
  },
  {
    name: 'Scoped REST & Webhooks',
    badge: 'Channel-Agnostic API',
    description:
      'Push custom in-app tickets, telemetry alerts, or contact center transcripts into the same append-only timeline with typed UUIDv7 IDs.',
    specs: ['Typed ws_/conv_ IDs', 'Standard Webhooks', 'API key scopes']
  }
]

export const HELP_CENTER_SOURCES = [
  'Native KB Markdown Editor',
  'GitHub Docs Repo Sync (Webhook + Pull)',
  'PDF & Markdown Batch Uploads',
  'SSRF-Safe URL & Sitemap Crawler'
] as const

export const LLMS_TXT_PREVIEW = `# Acme Cloud Help Center
> Official documentation index for humans and AI coding agents

## Getting Started
- [Custom Domains & Caddy TLS](https://help.acme.dev/articles/custom-domains.md)
- [Quickstart Web Widget (< 15 KB)](https://help.acme.dev/articles/widget-install.md)

## Security & API
- [HMAC Identity Verification](https://help.acme.dev/articles/hmac-auth.md)
- [Standard Webhooks & DLQ Replay](https://help.acme.dev/articles/webhooks.md)`

export const WORKFLOWS_API_CARDS: ReadonlyArray<WorkflowApiCardItem> = [
  {
    eyebrow: 'DETERMINISTIC AUTOMATION',
    title: 'Structured Workflows + YAML GitOps',
    description:
      'Build trigger → condition → action pipelines in a clean rule UI or manage them in Git with Zod validation and `subiza workflows sync`.',
    codeHint: 'trigger: "ai.escalated"'
  },
  {
    eyebrow: 'PRIORITY TARGETS',
    title: 'Business-Hours SLA Engine',
    description:
      'Track First Response and Resolution targets against workspace business hours and holidays, emitting 80% warning and breach events.',
    codeHint: 'sla_warning @ 80% elapsed'
  },
  {
    eyebrow: 'ZERO DATA DUPLICATION',
    title: 'Live Customer Context Cards',
    description:
      'Fetch live plan, MRR, and deployment telemetry via cached HMAC-signed POST requests rendered as declarative JSON blocks in the sidebar.',
    codeHint: 'stale-while-revalidate · 3s cap'
  },
  {
    eyebrow: 'OPENAPI 3.1 + SCALAR',
    title: 'Standard Webhooks & DLQ Replay',
    description:
      'Interactive Scalar reference at /docs, Eden Treaty end-to-end types, circuit-breaking outbound webhooks, and one-click DLQ replay.',
    codeHint: 'webhook-signature: v1,...'
  },
  {
    eyebrow: 'POSTGRES ROLLUPS',
    title: 'Fast Analytics & Built-In CSAT',
    description:
      'pg-boss hourly/daily rollups track FRT, Resolution, SLA %, AI Deflection %, BYOK spend, and 1–5 CSAT cards without ClickHouse.',
    codeHint: 'analytics_hourly_metrics'
  },
  {
    eyebrow: 'DEVELOPER TOOLING',
    title: 'Subiza CLI & Batch Importers',
    description:
      'Run the source-available CLI for doctor checks, db backup/restore, docs push, plus idempotent pg-boss importers for Intercom and Chatwoot migrations.',
    codeHint: 'doctor · db backup · docs push'
  }
]

export const DEPLOYMENT_TOPOLOGIES = {
  singleNode: {
    badge: 'DEFAULT SELF-HOSTED · TARGET < 350 MB RAM',
    title: 'Two-Container Single Node',
    subtitle: 'Designed for a $5–$10/mo VPS with Coolify, Dokploy, Railway & Fly templates.',
    nodes: [
      'subiza-app (Bun + ElysiaJS + React SPA + SSR Help Center + pg-boss)',
      'subiza-db (pgvector/pgvector:pg19 + RLS + halfvec HNSW + LISTEN/NOTIFY)'
    ],
    benchmark: 'Target benchmark: 10,000 idle WebSockets + 200 msg/s on 2 vCPU / 2 GB RAM'
  },
  scaleOut: {
    badge: 'ENV-VAR ACTIVATED · ZERO CODE CHANGES',
    title: 'Horizontal Multi-Node Cluster',
    subtitle: 'Powers multi-region Subiza Cloud and high-volume enterprise self-hosted clusters.',
    nodes: [
      'SUBIZA_ROLE=api,ws stateless replicas + SUBIZA_ROLE=worker background pools',
      'PUBSUB_DRIVER=valkey fanout + STORAGE_DRIVER=s3 (R2/S3/MinIO) + Caddy / Cloudflare TLS'
    ],
    benchmark: 'Zero downtime rolling schema migrations via pg_advisory_lock'
  }
} as const
