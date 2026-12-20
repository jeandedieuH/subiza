export const HERO_CONTENT = {
  lead: 'Bring chat, email, and WhatsApp into one shared inbox. Let AI draft replies while your team stays in charge.',
  finePrint: 'Free for 2 people · 300 live chats a month'
} as const

export const CHANNEL_ITEMS = [
  { name: 'Live chat', type: 'lucide' },
  { name: 'Gmail', type: 'image', src: '/images/integrations/gmail.svg' },
  { name: 'WhatsApp', type: 'image', src: '/images/integrations/whatsapp.svg' },
  { name: 'Slack', type: 'image', src: '/images/integrations/slack.svg' },
  { name: 'Discord', type: 'image', src: '/images/integrations/discord.svg' }
] as const

export interface SupportScenario {
  id: 'notes' | 'approval' | 'help'
  label: string
  title: string
  description: string
  href: '/features'
  hash: string
  linkLabel: string
}

export const SUPPORT_SCENARIOS: ReadonlyArray<SupportScenario> = [
  {
    id: 'notes',
    label: 'Hand off with context',
    title: 'Private notes and assignment keep the next reply informed.',
    description:
      'A teammate can see the whole customer history, leave a note only the team can read, and assign the conversation without forwarding screenshots.',
    href: '/features',
    hash: 'inbox',
    linkLabel: 'See the shared inbox'
  },
  {
    id: 'approval',
    label: 'Approve AI actions',
    title: 'AI can prepare the work while a person approves what happens next.',
    description:
      'Drafts, refunds, and account changes stay visible. Your team can adjust the amount or decline the action before anything runs.',
    href: '/features',
    hash: 'ai-mcp',
    linkLabel: 'See AI approvals'
  },
  {
    id: 'help',
    label: 'Answer once, reuse everywhere',
    title: 'Turn repeated answers into a helpful article and a better chat reply.',
    description:
      'Publish a help center article, shape the chat widget for your brand, and give customers a reliable answer before they wait.',
    href: '/features',
    hash: 'help-center',
    linkLabel: 'See help center publishing'
  }
]

export const HOSTING_CHOICES = [
  {
    name: 'Cloud',
    title: 'Start answering today.',
    description: 'A managed workspace with a free live-chat tier and flat monthly paid plans.',
    cta: 'Try Cloud free',
    href: 'signup'
  },
  {
    name: 'Self-hosted',
    title: 'Run the open core yourself.',
    description: 'Apache-2.0 core with unlimited agents and conversations on your own servers.',
    cta: 'Explore self-hosting',
    href: '/self-hosted'
  },
  {
    name: 'Enterprise',
    title: 'Shape access around your organization.',
    description:
      'Add SAML/OIDC single sign-on, custom RBAC roles, and dedicated rollout planning. Private help centers start on Scale.',
    cta: 'Talk to our team',
    href: '/enterprise'
  }
] as const

export const FINAL_CTA_CONTENT = {
  headline: 'Where would you like to run Subiza?',
  subtitle:
    'Tell us how many people need access and what you want to move. We’ll help you plan the rollout.'
} as const
