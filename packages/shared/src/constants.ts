export const WORKSPACE_ROLES = {
  owner: 'owner',
  admin: 'admin',
  agent: 'agent',
  viewer: 'viewer'
} as const

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[keyof typeof WORKSPACE_ROLES]

export const WORKSPACE_ROLE_VALUES = ['owner', 'admin', 'agent', 'viewer'] as const

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  agent: 2,
  admin: 3,
  owner: 4
}

export interface RoleCheckInput {
  role: WorkspaceRole
  required: WorkspaceRole
}

export function hasMinimumRole({ role, required }: RoleCheckInput): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required]
}

export const PRESENCE_STATUSES = {
  online: 'online',
  away: 'away',
  offline: 'offline'
} as const

export type PresenceStatus = (typeof PRESENCE_STATUSES)[keyof typeof PRESENCE_STATUSES]

export const TEAM_ROUTING_MODES = {
  manual: 'manual',
  roundRobin: 'round_robin',
  loadBalanced: 'load_balanced'
} as const

export type TeamRoutingMode = (typeof TEAM_ROUTING_MODES)[keyof typeof TEAM_ROUTING_MODES]

export const TEAM_ROUTING_MODE_VALUES = ['manual', 'round_robin', 'load_balanced'] as const

export const CONVERSATION_CHANNELS = {
  widget: 'widget',
  email: 'email',
  slack: 'slack',
  discord: 'discord',
  whatsapp: 'whatsapp',
  mobile: 'mobile',
  api: 'api'
} as const

export type ConversationChannel = (typeof CONVERSATION_CHANNELS)[keyof typeof CONVERSATION_CHANNELS]

export const CONVERSATION_CHANNEL_VALUES = [
  'widget',
  'email',
  'slack',
  'discord',
  'whatsapp',
  'mobile',
  'api'
] as const

export const CONVERSATION_STATUSES = {
  open: 'open',
  snoozed: 'snoozed',
  pendingAi: 'pending_ai',
  resolved: 'resolved'
} as const

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[keyof typeof CONVERSATION_STATUSES]

export const CONVERSATION_STATUS_VALUES = ['open', 'snoozed', 'pending_ai', 'resolved'] as const

export const CONVERSATION_PRIORITIES = {
  urgent: 'urgent',
  high: 'high',
  normal: 'normal',
  low: 'low'
} as const

export type ConversationPriority =
  (typeof CONVERSATION_PRIORITIES)[keyof typeof CONVERSATION_PRIORITIES]

export const CONVERSATION_PRIORITY_VALUES = ['urgent', 'high', 'normal', 'low'] as const

export const TIMELINE_ACTOR_TYPES = {
  contact: 'contact',
  agent: 'agent',
  aiAgent: 'ai_agent',
  system: 'system'
} as const

export type TimelineActorType = (typeof TIMELINE_ACTOR_TYPES)[keyof typeof TIMELINE_ACTOR_TYPES]

export const TIMELINE_ACTOR_TYPE_VALUES = ['contact', 'agent', 'ai_agent', 'system'] as const

export const TIMELINE_EVENT_TYPES = {
  message: 'message',
  internalNote: 'internal_note',
  statusChange: 'status_change',
  assignment: 'assignment',
  aiTrace: 'ai_trace',
  toolApprovalRequest: 'tool_approval_request',
  toolApprovalResolution: 'tool_approval_resolution',
  slaWarning: 'sla_warning',
  slaBreach: 'sla_breach',
  issueLink: 'issue_link'
} as const

export type TimelineEventType = (typeof TIMELINE_EVENT_TYPES)[keyof typeof TIMELINE_EVENT_TYPES]

export const TIMELINE_EVENT_TYPE_VALUES = [
  'message',
  'internal_note',
  'status_change',
  'assignment',
  'ai_trace',
  'tool_approval_request',
  'tool_approval_resolution',
  'sla_warning',
  'sla_breach',
  'issue_link'
] as const

export const TIMELINE_VISIBILITIES = {
  public: 'public',
  internal: 'internal'
} as const

export type TimelineVisibility = (typeof TIMELINE_VISIBILITIES)[keyof typeof TIMELINE_VISIBILITIES]

export const TIMELINE_VISIBILITY_VALUES = ['public', 'internal'] as const

export const CONTACT_IDENTITY_PROVIDERS = {
  externalId: 'external_id',
  email: 'email',
  whatsapp: 'whatsapp',
  slack: 'slack',
  discord: 'discord',
  anonymousToken: 'anonymous_token'
} as const

export type ContactIdentityProvider =
  (typeof CONTACT_IDENTITY_PROVIDERS)[keyof typeof CONTACT_IDENTITY_PROVIDERS]

export const CONTACT_IDENTITY_PROVIDER_VALUES = [
  'external_id',
  'email',
  'whatsapp',
  'slack',
  'discord',
  'anonymous_token'
] as const

export const INBOX_VIEWS = {
  myInbox: 'my_inbox',
  unassigned: 'unassigned',
  pendingAi: 'pending_ai',
  snoozed: 'snoozed',
  allOpen: 'all_open',
  resolved: 'resolved'
} as const

export type InboxView = (typeof INBOX_VIEWS)[keyof typeof INBOX_VIEWS]

export const INBOX_VIEW_VALUES = [
  'my_inbox',
  'unassigned',
  'pending_ai',
  'snoozed',
  'all_open',
  'resolved'
] as const

export const CHANNEL_CONNECTION_PROVIDERS = {
  emailWebhook: 'email_webhook',
  emailImapSmtp: 'email_imap_smtp',
  slack: 'slack',
  discord: 'discord',
  whatsapp: 'whatsapp'
} as const

export type ChannelConnectionProvider =
  (typeof CHANNEL_CONNECTION_PROVIDERS)[keyof typeof CHANNEL_CONNECTION_PROVIDERS]

export const CHANNEL_CONNECTION_PROVIDER_VALUES = [
  'email_webhook',
  'email_imap_smtp',
  'slack',
  'discord',
  'whatsapp'
] as const

export const EMAIL_WEBHOOK_PROVIDERS = {
  resend: 'resend',
  postmark: 'postmark',
  mailgun: 'mailgun',
  ses: 'ses',
  emailit: 'emailit'
} as const

export type EmailWebhookProvider =
  (typeof EMAIL_WEBHOOK_PROVIDERS)[keyof typeof EMAIL_WEBHOOK_PROVIDERS]

export const EMAIL_WEBHOOK_PROVIDER_VALUES = [
  'resend',
  'postmark',
  'mailgun',
  'ses',
  'emailit'
] as const
