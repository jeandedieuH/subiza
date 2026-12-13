export interface FeatureNavAnchor {
  id: string
  label: string
}

export const FEATURE_SECTIONS_NAV: ReadonlyArray<FeatureNavAnchor> = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'widget', label: 'Chat widget' },
  { id: 'ai-mcp', label: 'AI approvals' },
  { id: 'channels', label: 'Channels' },
  { id: 'help-center', label: 'Help center' },
  { id: 'workflows-api', label: 'Workflows' },
  { id: 'self-host', label: 'Self-host' }
]

export const CHANNEL_CARDS = [
  {
    name: 'Live chat',
    badge: 'Included',
    description:
      'A lightweight website widget for real-time questions, offline messages, and customer history.',
    specs: ['Custom colors and shape', 'Quick replies', 'Right-to-left locales']
  },
  {
    name: 'Email',
    badge: 'Growth',
    description:
      'Turn support email into shared conversations while keeping the customer timeline in one place.',
    specs: ['Inbound and outbound mail', 'Threading', 'Team assignment']
  },
  {
    name: 'Slack and Discord',
    badge: 'Growth',
    description:
      'Answer community or shared-channel questions without losing ownership inside the inbox.',
    specs: ['Shared channel sync', 'Private internal notes', 'Resolution state']
  },
  {
    name: 'WhatsApp',
    badge: 'Scale',
    description: 'Support customers in a familiar mobile channel when your plan includes WhatsApp.',
    specs: ['Template replies', 'Media handling', 'Conversation window awareness']
  }
] as const

export const HELP_CENTER_SOURCES = [
  'Write in the built-in editor',
  'Import Markdown',
  'Keep technical docs in Git',
  'Use articles as AI answer sources'
] as const

export const LLMS_TXT_PREVIEW = `# Northwind Help Center
> Answers for customers and AI assistants

## Orders
- [Change a delivery address](https://help.example.com/articles/change-address.md)
- [Understand a duplicate charge](https://help.example.com/articles/duplicate-charge.md)

## Account
- [Invite your teammates](https://help.example.com/articles/invite-teammates.md)`

export const WORKFLOW_EXAMPLES = [
  {
    title: 'Billing label routes to finance',
    trigger: 'When a conversation is labeled billing',
    action: 'Assign it to Finance and set a same-day response target'
  },
  {
    title: 'Delivery questions stay close to operations',
    trigger: 'When a customer mentions delivery or address',
    action: 'Add the operations label and suggest the delivery policy article'
  },
  {
    title: 'Resolution quality is visible',
    trigger: 'When a conversation closes',
    action: 'Offer a small satisfaction question and roll the result into reporting'
  }
] as const
