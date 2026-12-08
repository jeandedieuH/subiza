import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import type { InboxView } from '@subiza/shared'
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  Code2,
  CreditCard,
  GitBranch,
  Inbox,
  KeyRound,
  Layers,
  Lock,
  type LucideIcon,
  Mail,
  Megaphone,
  MessageSquare,
  Plug,
  Radio,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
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
  | '/settings/roles'
  | '/settings/sso'
  | '/settings/billing'
  | '/teams'
  | '/developer'
  | '/privacy'
  | '/audit-log'

export interface DomainSubItem {
  to: StaticAppRoute
  label: MessageDescriptor
  description: MessageDescriptor
  icon: LucideIcon
}

export interface PrimaryDomainConfig {
  id: NavDomainId
  label: MessageDescriptor
  icon: LucideIcon
  defaultRoute: StaticAppRoute | '/inbox/$view/{-$conversationId}'
  matchPaths: StaticAppRoute[]
  subItems?: DomainSubItem[]
}

export const INBOX_VIEW_ITEMS: ReadonlyArray<{
  id: InboxView
  label: MessageDescriptor
  icon: LucideIcon
}> = [
  { id: 'my_inbox', label: msg`My Inbox`, icon: UserCheck },
  { id: 'participating', label: msg`Participating`, icon: MessageSquare },
  { id: 'unassigned', label: msg`Unassigned`, icon: Inbox },
  { id: 'pending_ai', label: msg`Pending AI`, icon: Bot },
  { id: 'snoozed', label: msg`Snoozed`, icon: Clock },
  { id: 'all_open', label: msg`All Open`, icon: Layers },
  { id: 'resolved', label: msg`Resolved`, icon: CheckCircle2 }
]

export const PRIMARY_DOMAINS: ReadonlyArray<PrimaryDomainConfig> = [
  {
    id: 'inbox',
    label: msg`Inbox`,
    icon: Inbox,
    defaultRoute: '/inbox/$view/{-$conversationId}',
    matchPaths: []
  },
  {
    id: 'crm',
    label: msg`CRM`,
    icon: Users,
    defaultRoute: '/contacts',
    matchPaths: ['/contacts', '/companies'],
    subItems: [
      {
        to: '/contacts',
        label: msg`Contacts`,
        description: msg`People, segments & CSV import`,
        icon: Users
      },
      {
        to: '/companies',
        label: msg`Companies`,
        description: msg`Accounts & domain linking`,
        icon: Building2
      }
    ]
  },
  {
    id: 'knowledge',
    label: msg`Knowledge Base`,
    icon: BookOpen,
    defaultRoute: '/knowledge',
    matchPaths: ['/knowledge']
  },
  {
    id: 'ai',
    label: msg`AI & MCP`,
    icon: Sparkles,
    defaultRoute: '/ai',
    matchPaths: ['/ai', '/mcp'],
    subItems: [
      {
        to: '/ai',
        label: msg`AI Engine`,
        description: msg`BYOK models & autonomy`,
        icon: Bot
      },
      {
        to: '/mcp',
        label: msg`MCP Tools`,
        description: msg`Tool policies & guardrails`,
        icon: Plug
      }
    ]
  },
  {
    id: 'automation',
    label: msg`Automation`,
    icon: Workflow,
    defaultRoute: '/workflows',
    matchPaths: ['/workflows', '/proactive'],
    subItems: [
      {
        to: '/workflows',
        label: msg`Workflows & SLA`,
        description: msg`Visual builder, macros & SLAs`,
        icon: Workflow
      },
      {
        to: '/proactive',
        label: msg`Proactive Triggers`,
        description: msg`URL & dwell widget rules`,
        icon: Megaphone
      }
    ]
  },
  {
    id: 'channels',
    label: msg`Channels`,
    icon: Radio,
    defaultRoute: '/channels',
    matchPaths: ['/channels', '/integrations'],
    subItems: [
      {
        to: '/channels',
        label: msg`Channels & Widget`,
        description: msg`Email, WhatsApp & web embed`,
        icon: Mail
      },
      {
        to: '/integrations',
        label: msg`Integrations`,
        description: msg`GitHub, Linear, Slack & Discord`,
        icon: GitBranch
      }
    ]
  },
  {
    id: 'analytics',
    label: msg`Analytics`,
    icon: BarChart3,
    defaultRoute: '/analytics',
    matchPaths: ['/analytics']
  },
  {
    id: 'settings',
    label: msg`Settings`,
    icon: Settings,
    defaultRoute: '/settings',
    matchPaths: [
      '/settings',
      '/settings/security',
      '/settings/custom-attributes',
      '/settings/roles',
      '/settings/sso',
      '/settings/billing',
      '/teams',
      '/developer',
      '/privacy',
      '/audit-log'
    ],
    subItems: [
      {
        to: '/settings',
        label: msg`General`,
        description: msg`Workspace info, ID & branding`,
        icon: Building2
      },
      {
        to: '/settings/security',
        label: msg`Account Security`,
        description: msg`2FA authenticator & language`,
        icon: KeyRound
      },
      {
        to: '/teams',
        label: msg`Teams & Members`,
        description: msg`Routing queues & invitations`,
        icon: Users
      },
      {
        to: '/settings/custom-attributes',
        label: msg`Custom Attributes`,
        description: msg`Typed CRM fields & validation`,
        icon: Layers
      },
      {
        to: '/settings/roles',
        label: msg`Custom Roles`,
        description: msg`Granular RBAC & scopes`,
        icon: ShieldCheck
      },
      {
        to: '/settings/sso',
        label: msg`Enterprise SSO`,
        description: msg`SAML 2.0 & OIDC identity`,
        icon: Lock
      },
      {
        to: '/settings/billing',
        label: msg`Billing & Credits`,
        description: msg`Plans, seats & AI credits`,
        icon: CreditCard
      },
      {
        to: '/developer',
        label: msg`Developer Platform`,
        description: msg`API keys, webhooks & live cards`,
        icon: Code2
      },
      {
        to: '/privacy',
        label: msg`Privacy & Retention`,
        description: msg`Data lifecycle & GDPR tools`,
        icon: Shield
      },
      {
        to: '/audit-log',
        label: msg`Audit Log`,
        description: msg`Workspace security & admin trail`,
        icon: ScrollText
      }
    ]
  }
]
