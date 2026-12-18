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
  avatar: string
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
  { id: 'all', label: 'All conversations', count: 3 },
  { id: 'pending_ai', label: 'Needs review', count: 1 },
  { id: 'my_inbox', label: 'Mine', count: 1 },
  { id: 'resolved', label: 'Resolved', count: 1 }
] as const

export const HERO_DEMO_THREADS: ReadonlyArray<HeroDemoThread> = [
  {
    id: 'conv_mcp_refund',
    view: 'pending_ai',
    channel: 'widget',
    priority: 'urgent',
    statusLabel: 'Refund needs review',
    contactName: 'Elena Vance',
    contactEmail: 'elena@example.com',
    avatar: '/images/elena.webp',
    subject: 'Duplicate charge for invoice #INV-4092',
    snippet: 'I was charged twice for the same $48 invoice after switching plans.',
    relativeTime: '1m',
    customerCard: {
      plan: 'Growth',
      mrr: '$40/mo',
      region: 'United States',
      lastDeploy: 'Customer for 8 months'
    },
    messages: [
      {
        id: 'm1',
        sender: 'contact',
        author: 'Elena Vance',
        timestamp: '10:04',
        body: 'Hi — I think invoice #INV-4092 was charged twice. Each charge is $48.00. Can you refund the duplicate?'
      },
      {
        id: 'm2',
        sender: 'ai',
        author: 'Subiza AI',
        timestamp: '10:04',
        body: 'I found two matching charges. Please review the $48 refund before I send it.',
        citations: [{ id: '1', title: 'Duplicate charge policy' }]
      }
    ],
    mcpApproval: {
      serverName: 'Billing workspace',
      toolName: 'Refund duplicate charge',
      invoiceId: 'INV-4092',
      amountUsd: 48,
      maxAllowedUsd: 100,
      reason: 'duplicate charge',
      postApproveReply:
        'Done — I refunded $48.00 for invoice #INV-4092. Your card provider usually shows the refund within a few business days.'
    },
    aiTrace: {
      retrievalMs: 11,
      model: 'support assistant',
      tokens: 1180,
      costUsd: 'workspace AI credit',
      confidence: '0.95',
      chunks: ['duplicate charge policy', 'refund approval rule']
    }
  },
  {
    id: 'conv_delivery_address',
    view: 'my_inbox',
    channel: 'widget',
    priority: 'normal',
    statusLabel: 'Open · Mine',
    contactName: 'David Park',
    contactEmail: 'david@example.com',
    avatar: '/images/david.webp',
    subject: 'Can I change my delivery address?',
    snippet: 'The order has not shipped yet and I need it sent to the office.',
    relativeTime: '6m',
    presence: 'Priya is viewing',
    customerCard: {
      plan: 'Free',
      mrr: '$0/mo',
      region: 'Canada',
      lastDeploy: 'First conversation'
    },
    messages: [
      {
        id: 'm3',
        sender: 'contact',
        author: 'David Park',
        timestamp: '10:18',
        body: 'Can I change my delivery address? Order #A-1042 has not shipped yet, and I need it sent to our office instead.'
      },
      {
        id: 'm4',
        sender: 'note',
        author: 'Priya · private note',
        timestamp: '10:19',
        body: 'Order is still pending. Confirm the new address before updating the shipment.'
      }
    ],
    aiTrace: {
      retrievalMs: 9,
      model: 'support assistant',
      tokens: 520,
      costUsd: 'manual reply',
      confidence: '0.9',
      chunks: ['delivery address policy']
    }
  },
  {
    id: 'conv_team_invite',
    view: 'resolved',
    channel: 'email',
    priority: 'normal',
    statusLabel: 'Resolved',
    contactName: 'Nia Okafor',
    contactEmail: 'nia@example.com',
    avatar: '/images/nia.webp',
    subject: 'Inviting two teammates to the inbox',
    snippet: 'Nia needed the right invitation steps for a small support team.',
    relativeTime: '24m',
    customerCard: {
      plan: 'Growth trial',
      mrr: 'Trial',
      region: 'United Kingdom',
      lastDeploy: 'Joined this week'
    },
    messages: [
      {
        id: 'm5',
        sender: 'contact',
        author: 'Nia Okafor',
        timestamp: '09:58',
        body: 'How do I invite two teammates? We are moving support out of a shared email account this week.'
      },
      {
        id: 'm6',
        sender: 'agent',
        author: 'Maya Lin',
        timestamp: '10:02',
        body: 'Open Settings → Team, choose Invite, and send one invitation per person. Each teammate can use their own email address; you do not need a shared login.'
      }
    ],
    aiTrace: {
      retrievalMs: 13,
      model: 'support assistant',
      tokens: 610,
      costUsd: 'workspace AI credit',
      confidence: '0.92',
      chunks: ['team invitation guide']
    }
  }
]

export interface DeveloperCodeTab {
  id: string
  label: string
  filename: string
  language: string
  code: string
}

export const DEVELOPER_CODE_TABS: ReadonlyArray<DeveloperCodeTab> = [
  {
    id: 'compose',
    label: 'compose',
    filename: 'deploy/docker-compose.yml',
    language: 'bash',
    code: `# From the repository guide
git clone https://github.com/jeandedieuh/subiza.git
cd subiza/deploy
cp .env.example .env

# Edit .env and replace every empty secret.
# Generate suitable random values with:
openssl rand -hex 32

# Then start the application and PostgreSQL/pgvector:
docker compose up -d
# add --profile tls for the bundled Caddy HTTPS proxy
docker compose logs -f subiza-app`
  },
  {
    id: 'env',
    label: 'environment',
    filename: 'deploy/.env — required values only',
    language: 'env',
    code: `# Use fresh random values; never reuse documentation examples.
SUBIZA_ENCRYPTION_KEY=<64 hex chars>
BETTER_AUTH_SECRET=<long random string>
POSTGRES_PASSWORD=<random>
SUBIZA_APP_DB_PASSWORD=<random-different>
APP_URL=https://support.example.com
PLATFORM_URL=https://support.example.com
MAIL_FROM=support@example.com
SMTP_HOST=smtp.example.com
SMTP_USER=<smtp user>
SMTP_PASSWORD=<smtp password>`
  },
  {
    id: 'backups',
    label: 'backups',
    filename: 'nightly pg_dump to S3-compatible storage',
    language: 'bash',
    code: `# Enable the backup sidecar after configuring S3 values in deploy/.env
docker compose --profile backup up -d
docker compose logs backup

# The sidecar writes compressed pg_dump archives on boot and then nightly.
# Test restores periodically; migrations are forward-only.`
  },
  {
    id: 'upgrade',
    label: 'upgrade',
    filename: 'deliberate image upgrade',
    language: 'bash',
    code: `cd deploy
# 1. Take a fresh database snapshot first.
docker compose --profile backup exec backup sh /usr/local/bin/pg-dump-s3.sh

# 2. Pull the pinned image version and recreate services.
docker compose pull
docker compose up -d

# 3. Verify database and runtime wiring.
curl -fsS http://localhost:3000/health/ready
docker compose logs --tail 50 subiza-app`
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

export interface WidgetQuickReply {
  question: string
  answer: string
}

export interface WidgetLocalePreset {
  id: 'en' | 'fr' | 'ar'
  label: string
  dir: 'ltr' | 'rtl'
  teamTitle: string
  greeting: string
  resetLabel: string
  quickReplies: ReadonlyArray<WidgetQuickReply>
}

export const WIDGET_PLAYGROUND_LOCALES: ReadonlyArray<WidgetLocalePreset> = [
  {
    id: 'en',
    label: 'English (LTR)',
    dir: 'ltr',
    teamTitle: 'Subiza Support',
    greeting: 'Hi! How can we help with your order?',
    resetLabel: 'Start over',
    quickReplies: [
      {
        question: 'Change my address',
        answer: 'Send the new address before your order ships.'
      },
      {
        question: 'Find my receipt',
        answer: 'Open Order history, choose your order, then select Receipt.'
      }
    ]
  },
  {
    id: 'fr',
    label: 'Français (LTR)',
    dir: 'ltr',
    teamTitle: 'Support Subiza',
    greeting: 'Bonjour ! Comment pouvons-nous vous aider avec votre commande ?',
    resetLabel: 'Recommencer',
    quickReplies: [
      {
        question: 'Changer mon adresse',
        answer: 'Envoyez la nouvelle adresse avant l’expédition de votre commande.'
      },
      {
        question: 'Retrouver mon reçu',
        answer:
          'Ouvrez Historique des commandes, choisissez votre commande, puis sélectionnez Reçu.'
      }
    ]
  },
  {
    id: 'ar',
    label: 'العربية (RTL)',
    dir: 'rtl',
    teamTitle: 'دعم سوبيزا',
    greeting: 'مرحبًا! كيف يمكننا المساعدة في طلبك؟',
    resetLabel: 'البدء من جديد',
    quickReplies: [
      {
        question: 'تغيير عنواني',
        answer: 'أرسل العنوان الجديد قبل شحن طلبك.'
      },
      {
        question: 'العثور على إيصالي',
        answer: 'افتح سجل الطلبات، اختر طلبك، ثم حدد الإيصال.'
      }
    ]
  }
]

export interface AiPlaygroundScenario {
  id: 'autonomous' | 'copilot' | 'mcp'
  label: string
  rawPrompt: string
  redactedPrompt: string
  outputSummary: string
  citation: string
}

export const AI_MCP_SCENARIOS: ReadonlyArray<AiPlaygroundScenario> = [
  {
    id: 'autonomous',
    label: 'Answer a question',
    rawPrompt: 'Can you send my receipt to elena@example.com? I need it for our expenses.',
    redactedPrompt: 'Can you send my receipt to [email address]? I need it for our expenses.',
    outputSummary:
      'Open Order history, choose your order, then select Receipt. You can send it to the email address already attached to the order.',
    citation: 'Finding receipts'
  },
  {
    id: 'copilot',
    label: 'Draft a reply',
    rawPrompt: 'Please change the delivery address for order #A-1042 to 18 Cedar Street, Montreal.',
    redactedPrompt: 'Please change the delivery address for order #A-1042 to [street address].',
    outputSummary:
      'I can help with that. Please confirm the order number before we update the delivery address.',
    citation: 'Delivery changes'
  },
  {
    id: 'mcp',
    label: 'Review a refund',
    rawPrompt: 'I was charged twice for invoice #INV-4092. My email is elena@example.com.',
    redactedPrompt: 'I was charged twice for invoice #INV-4092. My email is [email address].',
    outputSummary:
      'I found two charges for invoice #INV-4092. Please review the refund before I send it.',
    citation: 'Duplicate charge policy'
  }
]
