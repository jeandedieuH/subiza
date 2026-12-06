import type { InboxView } from '@subiza/shared'
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Code2,
  GitBranch,
  Inbox,
  KeyRound,
  Layers,
  type LucideIcon,
  Mail,
  Megaphone,
  MessageSquare,
  Plug,
  Radio,
  ScrollText,
  Settings,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  Workflow
} from 'lucide-react'

export type NavDomainId =
  | 'inbox'
  | 'crm'
  | 'knowledge'
  | 'ai'
  | 'automation'
  | 'channels'
  | 'analytics'
  | 'settings'

export type StaticAppRoute =
  | '/contacts'
  | '/companies'
  | '/knowledge'
  | '/ai'
  | '/mcp'
  | '/workflows'
  | '/proactive'
  | '/channels'
  | '/integrations'
  | '/analytics'
  | '/notifications'
  | '/settings'
  | '/settings/security'
  | '/settings/custom-attributes'
  | '/teams'
  | '/developer'
  | '/privacy'
  | '/audit-log'

export interface DomainSubItem {
  to: StaticAppRoute
  label: string
  description: string
  icon: LucideIcon
}

export interface PrimaryDomainConfig {
  id: NavDomainId
  label: string
  icon: LucideIcon
  defaultRoute: StaticAppRoute | '/inbox/$view/{-$conversationId}'
  matchPaths: StaticAppRoute[]
  subItems?: DomainSubItem[]
}

export const INBOX_VIEW_ITEMS: ReadonlyArray<{
  id: InboxView
  label: string
  icon: LucideIcon
}> = [
  { id: 'my_inbox', label: 'My Inbox', icon: UserCheck },
  { id: 'participating', label: 'Participating', icon: MessageSquare },
  { id: 'unassigned', label: 'Unassigned', icon: Inbox },
  { id: 'pending_ai', label: 'Pending AI', icon: Bot },
  { id: 'snoozed', label: 'Snoozed', icon: Clock },
  { id: 'all_open', label: 'All Open', icon: Layers },
  { id: 'resolved', label: 'Resolved', icon: CheckCircle2 }
]

export const PRIMARY_DOMAINS: ReadonlyArray<PrimaryDomainConfig> = [
  {
    id: 'inbox',
    label: 'Inbox',
    icon: Inbox,
    defaultRoute: '/inbox/$view/{-$conversationId}',
    matchPaths: []
  },
  {
    id: 'crm',
    label: 'CRM',
    icon: Users,
    defaultRoute: '/contacts',
    matchPaths: ['/contacts', '/companies'],
    subItems: [
      {
        to: '/contacts',
        label: 'Contacts',
        description: 'People, segments & CSV import',
        icon: Users
      },
      {
        to: '/companies',
        label: 'Companies',
        description: 'Accounts & domain linking',
        icon: Building2
      }
    ]
  },
  {
    id: 'knowledge',
    label: 'Knowledge Base',
    icon: BookOpen,
    defaultRoute: '/knowledge',
    matchPaths: ['/knowledge']
  },
  {
    id: 'ai',
    label: 'AI & MCP',
    icon: Sparkles,
    defaultRoute: '/ai',
    matchPaths: ['/ai', '/mcp'],
    subItems: [
      {
        to: '/ai',
        label: 'AI Engine',
        description: 'BYOK models & autonomy',
        icon: Bot
      },
      {
        to: '/mcp',
        label: 'MCP Tools',
        description: 'Tool policies & guardrails',
        icon: Plug
      }
    ]
  },
  {
    id: 'automation',
    label: 'Automation',
    icon: Workflow,
    defaultRoute: '/workflows',
    matchPaths: ['/workflows', '/proactive'],
    subItems: [
      {
        to: '/workflows',
        label: 'Workflows & SLA',
        description: 'Visual builder, macros & SLAs',
        icon: Workflow
      },
      {
        to: '/proactive',
        label: 'Proactive Triggers',
        description: 'URL & dwell widget rules',
        icon: Megaphone
      }
    ]
  },
  {
    id: 'channels',
    label: 'Channels',
    icon: Radio,
    defaultRoute: '/channels',
    matchPaths: ['/channels', '/integrations'],
    subItems: [
      {
        to: '/channels',
        label: 'Channels & Widget',
        description: 'Email, WhatsApp & web embed',
        icon: Mail
      },
      {
        to: '/integrations',
        label: 'Integrations',
        description: 'GitHub, Linear, Slack & Discord',
        icon: GitBranch
      }
    ]
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: BarChart3,
    defaultRoute: '/analytics',
    matchPaths: ['/analytics']
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    defaultRoute: '/settings',
    matchPaths: [
      '/settings',
      '/settings/security',
      '/settings/custom-attributes',
      '/teams',
      '/developer',
      '/privacy',
      '/audit-log'
    ],
    subItems: [
      {
        to: '/settings',
        label: 'General',
        description: 'Workspace info, ID & branding',
        icon: Building2
      },
      {
        to: '/settings/security',
        label: 'Account Security',
        description: '2FA authenticator & backup codes',
        icon: KeyRound
      },
      {
        to: '/teams',
        label: 'Teams & Members',
        description: 'Routing queues & invitations',
        icon: Users
      },
      {
        to: '/settings/custom-attributes',
        label: 'Custom Attributes',
        description: 'Typed CRM fields & validation',
        icon: Layers
      },
      {
        to: '/developer',
        label: 'Developer Platform',
        description: 'API keys, webhooks & live cards',
        icon: Code2
      },
      {
        to: '/privacy',
        label: 'Privacy & Retention',
        description: 'Data lifecycle & GDPR tools',
        icon: Shield
      },
      {
        to: '/audit-log',
        label: 'Audit Log',
        description: 'Workspace security & admin trail',
        icon: ScrollText
      }
    ]
  }
]
