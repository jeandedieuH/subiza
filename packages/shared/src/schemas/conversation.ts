import { z } from 'zod'
import {
  CONTACT_IDENTITY_PROVIDER_VALUES,
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  INBOX_VIEW_VALUES,
  MESSAGE_DELIVERY_STATUS_VALUES,
  PRESENCE_STATUSES,
  TIMELINE_ACTOR_TYPE_VALUES,
  TIMELINE_EVENT_TYPE_VALUES,
  TIMELINE_VISIBILITY_VALUES,
  WORKSPACE_ROLE_VALUES
} from '../constants'

export const attachmentSchema = z.object({
  id: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  url: z.string()
})

export type AttachmentDto = z.infer<typeof attachmentSchema>

export const contactIdentitySchema = z.object({
  id: z.string(),
  provider: z.enum(CONTACT_IDENTITY_PROVIDER_VALUES),
  identifier: z.string(),
  verifiedAt: z.string().nullable(),
  createdAt: z.string()
})

export type ContactIdentityDto = z.infer<typeof contactIdentitySchema>

export const contactSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  companyId: z.string().nullable(),
  companyName: z.string().nullable().optional(),
  name: z.string().nullable(),
  primaryEmail: z.string().nullable(),
  phone: z.string().nullable(),
  locale: z.string(),
  timezone: z.string().nullable(),
  avatarUrl: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  socialProfiles: z.record(z.string(), z.string()).optional(),
  blockedAt: z.string().nullable().optional(),
  blockedReason: z.string().nullable().optional(),
  attributes: z.record(z.string(), z.unknown()),
  firstSeenAt: z.string(),
  lastSeenAt: z.string()
})

export type ContactSummaryDto = z.infer<typeof contactSummarySchema>

export const contactDetailSchema = contactSummarySchema.extend({
  identities: z.array(contactIdentitySchema)
})

export type ContactDetailDto = z.infer<typeof contactDetailSchema>

export const workspaceMemberSummarySchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(WORKSPACE_ROLE_VALUES),
  customRoleId: z.string().nullable().optional(),
  presenceStatus: z.enum([
    PRESENCE_STATUSES.online,
    PRESENCE_STATUSES.away,
    PRESENCE_STATUSES.offline
  ]),
  maxConcurrentChats: z.number().int().positive(),
  createdAt: z.string()
})

export type WorkspaceMemberSummaryDto = z.infer<typeof workspaceMemberSummarySchema>

export const conversationSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  contactId: z.string(),
  contactName: z.string().nullable(),
  contactEmail: z.string().nullable(),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES),
  status: z.enum(CONVERSATION_STATUS_VALUES),
  priority: z.enum(CONVERSATION_PRIORITY_VALUES),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  teamId: z.string().nullable(),
  subject: z.string().nullable(),
  tags: z.array(z.string()),
  snoozedUntil: z.string().nullable(),
  slaPolicyId: z.string().nullable().optional(),
  firstResponseDueAt: z.string().nullable().optional(),
  firstRespondedAt: z.string().nullable().optional(),
  resolutionDueAt: z.string().nullable().optional(),
  resolvedAt: z.string().nullable().optional(),
  slaStatus: z.enum(['ok', 'warning', 'breached']).nullable().optional(),
  lastEventId: z.string().nullable(),
  lastEventAt: z.string().nullable(),
  lastEventPreview: z.string().nullable(),
  lastEventSeq: z.number().int().nonnegative().optional(),
  unread: z.boolean().optional(),
  aiHandoffReason: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type ConversationSummaryDto = z.infer<typeof conversationSummarySchema>

export const timelineEventSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  conversationId: z.string(),
  seqNum: z.number().int().nonnegative(),
  actorType: z.enum(TIMELINE_ACTOR_TYPE_VALUES),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  eventType: z.enum(TIMELINE_EVENT_TYPE_VALUES),
  visibility: z.enum(TIMELINE_VISIBILITY_VALUES),
  bodyMarkdown: z.string(),
  bodyHtmlSanitized: z.string().nullable().optional(),
  attachments: z.array(attachmentSchema),
  channelMeta: z.record(z.string(), z.unknown()),
  replyToEventId: z.string().nullable().optional(),
  deliveryStatus: z.enum(MESSAGE_DELIVERY_STATUS_VALUES).nullable().optional(),
  deliveredAt: z.string().nullable().optional(),
  readAt: z.string().nullable().optional(),
  translations: z.record(z.string(), z.string()).optional(),
  transcriptText: z.string().nullable().optional(),
  interactivePayload: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string()
})

export type TimelineEventDto = z.infer<typeof timelineEventSchema>

export const createMessageInputSchema = z.object({
  bodyMarkdown: z.string().trim().min(1, 'Message cannot be empty').max(20_000),
  visibility: z.enum(TIMELINE_VISIBILITY_VALUES).default('public'),
  attachmentIds: z.array(z.string()).max(10).optional(),
  replyToEventId: z.string().trim().min(1).optional(),
  resolveAfterSend: z.boolean().optional(),
  emailSubject: z.string().trim().max(200).optional(),
  emailCc: z.array(z.string().email()).max(20).optional(),
  emailBcc: z.array(z.string().email()).max(20).optional()
})

export type CreateMessageInput = z.infer<typeof createMessageInputSchema>

export const updateConversationInputSchema = z.object({
  status: z.enum(CONVERSATION_STATUS_VALUES).optional(),
  priority: z.enum(CONVERSATION_PRIORITY_VALUES).optional(),
  assigneeId: z.string().nullable().optional(),
  teamId: z.string().nullable().optional(),
  subject: z.string().trim().max(200).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  snoozedUntil: z.string().datetime().nullable().optional()
})

export type UpdateConversationInput = z.infer<typeof updateConversationInputSchema>

export const listConversationsQuerySchema = z.object({
  view: z.enum(INBOX_VIEW_VALUES).default('all_open'),
  search: z.string().trim().max(120).optional(),
  assigneeId: z.string().optional(),
  teamId: z.string().optional(),
  priority: z.enum(CONVERSATION_PRIORITY_VALUES).optional(),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES).optional(),
  status: z.enum(CONVERSATION_STATUS_VALUES).optional(),
  label: z.string().trim().max(64).optional(),
  sortBy: z.enum(['last_event_at', 'created_at', 'priority']).default('last_event_at'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(100).default(50)
})

export type ListConversationsQuery = z.infer<typeof listConversationsQuerySchema>

export const inboxViewCountsSchema = z.object({
  my_inbox: z.number().int().nonnegative(),
  participating: z.number().int().nonnegative(),
  unassigned: z.number().int().nonnegative(),
  pending_ai: z.number().int().nonnegative(),
  snoozed: z.number().int().nonnegative(),
  all_open: z.number().int().nonnegative(),
  resolved: z.number().int().nonnegative()
})

export type InboxViewCountsDto = z.infer<typeof inboxViewCountsSchema>
