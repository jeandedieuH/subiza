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
  instagram: 'instagram',
  facebookMessenger: 'facebook_messenger',
  telegram: 'telegram',
  twilioSms: 'twilio_sms',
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
  'instagram',
  'facebook_messenger',
  'telegram',
  'twilio_sms',
  'mobile',
  'api'
] as const

export const CONVERSATION_STATUSES = {
  open: 'open',
  snoozed: 'snoozed',
  pendingAi: 'pending_ai',
  resolved: 'resolved',
  overQuota: 'over_quota'
} as const

export type ConversationStatus = (typeof CONVERSATION_STATUSES)[keyof typeof CONVERSATION_STATUSES]

export const CONVERSATION_STATUS_VALUES = [
  'open',
  'snoozed',
  'pending_ai',
  'resolved',
  'over_quota'
] as const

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
  issueLink: 'issue_link',
  csatSubmitted: 'csat_submitted'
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
  'issue_link',
  'csat_submitted'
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
  instagram: 'instagram',
  facebookMessenger: 'facebook_messenger',
  telegram: 'telegram',
  twilioSms: 'twilio_sms',
  apiChannel: 'api_channel',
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
  'instagram',
  'facebook_messenger',
  'telegram',
  'twilio_sms',
  'api_channel',
  'slack',
  'discord',
  'anonymous_token'
] as const

export const INBOX_VIEWS = {
  myInbox: 'my_inbox',
  participating: 'participating',
  unassigned: 'unassigned',
  pendingAi: 'pending_ai',
  snoozed: 'snoozed',
  allOpen: 'all_open',
  resolved: 'resolved'
} as const

export type InboxView = (typeof INBOX_VIEWS)[keyof typeof INBOX_VIEWS]

export const INBOX_VIEW_VALUES = [
  'my_inbox',
  'participating',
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
  whatsapp: 'whatsapp',
  instagram: 'instagram',
  facebookMessenger: 'facebook_messenger',
  telegram: 'telegram',
  twilioSms: 'twilio_sms',
  emailOauthGmail: 'email_oauth_gmail',
  emailOauthMicrosoft: 'email_oauth_microsoft',
  apiChannel: 'api_channel'
} as const

export type ChannelConnectionProvider =
  (typeof CHANNEL_CONNECTION_PROVIDERS)[keyof typeof CHANNEL_CONNECTION_PROVIDERS]

export const CHANNEL_CONNECTION_PROVIDER_VALUES = [
  'email_webhook',
  'email_imap_smtp',
  'slack',
  'discord',
  'whatsapp',
  'instagram',
  'facebook_messenger',
  'telegram',
  'twilio_sms',
  'email_oauth_gmail',
  'email_oauth_microsoft',
  'api_channel'
] as const

export const MESSAGE_DELIVERY_STATUSES = {
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  failed: 'failed'
} as const

export type MessageDeliveryStatus =
  (typeof MESSAGE_DELIVERY_STATUSES)[keyof typeof MESSAGE_DELIVERY_STATUSES]

export const MESSAGE_DELIVERY_STATUS_VALUES = ['sent', 'delivered', 'read', 'failed'] as const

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

export const AI_PROVIDERS = {
  gateway: 'gateway',
  openai: 'openai',
  anthropic: 'anthropic',
  gemini: 'gemini',
  openrouter: 'openrouter',
  ollama: 'ollama',
  vllm: 'vllm'
} as const

export type AiProvider = (typeof AI_PROVIDERS)[keyof typeof AI_PROVIDERS]

export const AI_PROVIDER_VALUES = [
  'gateway',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'ollama',
  'vllm'
] as const

export const PLATFORM_ROLES = {
  user: 'user',
  supportOps: 'support_ops',
  platformAdmin: 'platform_admin',
  superAdmin: 'super_admin'
} as const

export type PlatformRole = (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES]

export const PLATFORM_ROLE_VALUES = [
  'user',
  'support_ops',
  'platform_admin',
  'super_admin'
] as const

const PLATFORM_ROLE_RANK: Record<PlatformRole, number> = {
  user: 0,
  support_ops: 1,
  platform_admin: 2,
  super_admin: 3
}

export function hasMinimumPlatformRole({
  role,
  required
}: {
  role: PlatformRole
  required: PlatformRole
}): boolean {
  return PLATFORM_ROLE_RANK[role] >= PLATFORM_ROLE_RANK[required]
}

export const PLAN_TIERS = {
  oss: 'oss',
  free: 'free',
  starter: 'starter',
  growth: 'growth',
  scale: 'scale',
  enterprise: 'enterprise'
} as const

export type PlanTier = (typeof PLAN_TIERS)[keyof typeof PLAN_TIERS]

export const PLAN_TIER_VALUES = ['oss', 'free', 'starter', 'growth', 'scale', 'enterprise'] as const

export const WORKSPACE_STATUS_VALUES = ['active', 'suspended'] as const
export type WorkspaceStatus = (typeof WORKSPACE_STATUS_VALUES)[number]

export const AI_OVER_BUDGET_ACTION_VALUES = [
  'warn_only',
  'downgrade_model',
  'copilot_only',
  'pause_ai'
] as const
export type AiOverBudgetAction = (typeof AI_OVER_BUDGET_ACTION_VALUES)[number]

export const AI_KILL_SWITCH_MODE_VALUES = ['active', 'copilot_only', 'paused'] as const
export type AiKillSwitchMode = (typeof AI_KILL_SWITCH_MODE_VALUES)[number]

export const AI_BILLING_SOURCE_VALUES = ['managed', 'byok'] as const
export type AiBillingSource = (typeof AI_BILLING_SOURCE_VALUES)[number]

export const AI_MODEL_KIND_VALUES = ['chat', 'embedding'] as const
export type AiModelKind = (typeof AI_MODEL_KIND_VALUES)[number]

export const AI_MODEL_STATUS_VALUES = ['active', 'deprecated', 'disabled'] as const
export type AiModelStatus = (typeof AI_MODEL_STATUS_VALUES)[number]

export const AI_TIERS = {
  router: 'router',
  supportAgent: 'support_agent',
  copilot: 'copilot'
} as const

export type AiTier = (typeof AI_TIERS)[keyof typeof AI_TIERS]

export const AI_TIER_VALUES = ['router', 'support_agent', 'copilot'] as const

export const AI_AUTONOMY_MODES = {
  off: 'off',
  copilotOnly: 'copilot_only',
  autonomous: 'autonomous'
} as const

export type AiAutonomyMode = (typeof AI_AUTONOMY_MODES)[keyof typeof AI_AUTONOMY_MODES]

export const AI_AUTONOMY_MODE_VALUES = ['off', 'copilot_only', 'autonomous'] as const

export const AI_SENTIMENT_VALUES = ['positive', 'neutral', 'negative', 'very_negative'] as const

export type AiSentiment = (typeof AI_SENTIMENT_VALUES)[number]

export const MCP_TRANSPORTS = {
  streamableHttp: 'streamable_http',
  httpSse: 'http_sse'
} as const

export type McpTransport = (typeof MCP_TRANSPORTS)[keyof typeof MCP_TRANSPORTS]

export const MCP_TRANSPORT_VALUES = ['streamable_http', 'http_sse'] as const

export const MCP_TOOL_POLICIES = {
  autoAllow: 'auto_allow',
  requireApproval: 'require_approval',
  disabled: 'disabled'
} as const

export type McpToolPolicy = (typeof MCP_TOOL_POLICIES)[keyof typeof MCP_TOOL_POLICIES]

export const MCP_TOOL_POLICY_VALUES = ['auto_allow', 'require_approval', 'disabled'] as const

export const MCP_APPROVAL_STATUSES = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
  executed: 'executed',
  failed: 'failed'
} as const

export type McpApprovalStatus = (typeof MCP_APPROVAL_STATUSES)[keyof typeof MCP_APPROVAL_STATUSES]

export const MCP_APPROVAL_STATUS_VALUES = [
  'pending',
  'approved',
  'rejected',
  'executed',
  'failed'
] as const

export const API_KEY_SCOPE_VALUES = [
  '*',
  'conversations:read',
  'conversations:write',
  'contacts:read',
  'contacts:write',
  'companies:read',
  'companies:write',
  'teams:read',
  'labels:manage',
  'knowledge:read',
  'knowledge:write',
  'webhooks:manage',
  'workflows:manage',
  'imports:manage',
  'integrations:manage',
  'channels:manage',
  'analytics:read',
  'gdpr:manage'
] as const

export type ApiKeyScope = (typeof API_KEY_SCOPE_VALUES)[number]

export const STANDARD_WEBHOOK_EVENT_VALUES = [
  'conversation.created',
  'conversation.updated',
  'conversation.status_changed',
  'message.created',
  'timeline_event.created',
  'form.submitted',
  'ai.escalated',
  'sla.warning',
  'sla.breached',
  'issue.linked',
  'issue.updated',
  'csat.submitted',
  'contact.created',
  'company.created'
] as const

export type StandardWebhookEventType = (typeof STANDARD_WEBHOOK_EVENT_VALUES)[number]

export const WORKFLOW_TRIGGER_VALUES = [
  'conversation.created',
  'timeline_event.created',
  'form.submitted',
  'conversation.status_changed',
  'ai.escalated',
  'sla.warning',
  'sla.breached',
  'manual_macro'
] as const

export type WorkflowTrigger = (typeof WORKFLOW_TRIGGER_VALUES)[number]

export const WORKFLOW_CONDITION_OPERATOR_VALUES = [
  'equals',
  'not_equals',
  'in',
  'not_in',
  'contains',
  'not_contains',
  'exists',
  'not_exists',
  'gt',
  'gte',
  'lt',
  'lte',
  'matches',
  'ai_detects',
  'ai_not_detects'
] as const

export type WorkflowConditionOperator = (typeof WORKFLOW_CONDITION_OPERATOR_VALUES)[number]

export const WORKFLOW_ACTION_TYPE_VALUES = [
  'assign_agent',
  'assign_team',
  'add_tags',
  'remove_tags',
  'set_priority',
  'set_status',
  'reply_template',
  'trigger_ai_agent',
  'send_webhook',
  'invoke_macro',
  'send_slack_alert',
  'create_issue'
] as const

export type WorkflowActionType = (typeof WORKFLOW_ACTION_TYPE_VALUES)[number]

export const SLA_WARNING_THRESHOLD_VALUES = [0.5, 0.75, 0.8, 0.9] as const

export const ENGINEERING_PROVIDER_VALUES = ['slack', 'discord', 'github', 'linear'] as const

export type EngineeringProvider = (typeof ENGINEERING_PROVIDER_VALUES)[number]

export const LIVE_CARD_BLOCK_TYPE_VALUES = [
  'header',
  'key_value',
  'badge',
  'divider',
  'link_button',
  'action_button'
] as const

export type LiveCardBlockType = (typeof LIVE_CARD_BLOCK_TYPE_VALUES)[number]

export const NOTIFICATION_KIND_VALUES = [
  'mention',
  'assigned',
  'new_message',
  'sla_warning',
  'sla_breach',
  'mcp_approval'
] as const

export type NotificationKind = (typeof NOTIFICATION_KIND_VALUES)[number]

export const PUSH_SUBSCRIPTION_KIND_VALUES = ['web_push', 'expo'] as const

export type PushSubscriptionKind = (typeof PUSH_SUBSCRIPTION_KIND_VALUES)[number]

export const EMAIL_DIGEST_MODE_VALUES = ['off', 'instant', 'hourly', 'daily'] as const

export type EmailDigestMode = (typeof EMAIL_DIGEST_MODE_VALUES)[number]

export const ASSIGNMENT_TARGET_TYPE_VALUES = ['team', 'channel', 'workspace'] as const

export type AssignmentTargetType = (typeof ASSIGNMENT_TARGET_TYPE_VALUES)[number]

export const ASSIGNMENT_DISTRIBUTION_MODE_VALUES = ['round_robin', 'balanced'] as const

export type AssignmentDistributionMode = (typeof ASSIGNMENT_DISTRIBUTION_MODE_VALUES)[number]

export const ASSIGNMENT_QUEUE_PRIORITY_VALUES = ['earliest_created', 'longest_waiting'] as const

export type AssignmentQueuePriority = (typeof ASSIGNMENT_QUEUE_PRIORITY_VALUES)[number]

export const CONTACT_NOTE_SOURCE_VALUES = ['agent', 'ai_memory', 'import'] as const

export type ContactNoteSource = (typeof CONTACT_NOTE_SOURCE_VALUES)[number]

export const CUSTOM_ATTRIBUTE_SCOPE_VALUES = ['contact', 'conversation', 'company'] as const

export type CustomAttributeScope = (typeof CUSTOM_ATTRIBUTE_SCOPE_VALUES)[number]

export const CUSTOM_ATTRIBUTE_DATA_TYPE_VALUES = [
  'text',
  'number',
  'date',
  'boolean',
  'list',
  'link'
] as const

export type CustomAttributeDataType = (typeof CUSTOM_ATTRIBUTE_DATA_TYPE_VALUES)[number]

export const SAVED_SEGMENT_SCOPE_VALUES = ['contact', 'company'] as const

export type SavedSegmentScope = (typeof SAVED_SEGMENT_SCOPE_VALUES)[number]

export const SEGMENT_FILTER_OPERATOR_VALUES = [
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'exists',
  'not_exists',
  'in',
  'not_in',
  'gt',
  'gte',
  'lt',
  'lte'
] as const

export type SegmentFilterOperator = (typeof SEGMENT_FILTER_OPERATOR_VALUES)[number]

export const AI_INACTIVITY_MODE_VALUES = ['review_and_decide', 'always_resolve', 'wait'] as const

export type AiInactivityMode = (typeof AI_INACTIVITY_MODE_VALUES)[number]

export const AI_EDITOR_ACTION_VALUES = [
  'rephrase',
  'fix_grammar',
  'expand',
  'shorten',
  'tone_friendly',
  'tone_formal',
  'summarize_thread'
] as const

export type AiEditorAction = (typeof AI_EDITOR_ACTION_VALUES)[number]

export const AI_KB_SUGGESTION_STATUS_VALUES = ['pending', 'approved', 'dismissed'] as const

export type AiKbSuggestionStatus = (typeof AI_KB_SUGGESTION_STATUS_VALUES)[number]

export const CHANNEL_MAX_CHARS: Record<ConversationChannel, number> = {
  whatsapp: 4096,
  instagram: 1000,
  facebook_messenger: 2000,
  twilio_sms: 1600,
  telegram: 4096,
  slack: 4000,
  discord: 2000,
  widget: 8000,
  email: 12_000,
  mobile: 8000,
  api: 8000
}
