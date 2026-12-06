import { z } from 'zod'
import {
  ASSIGNMENT_DISTRIBUTION_MODE_VALUES,
  ASSIGNMENT_QUEUE_PRIORITY_VALUES,
  ASSIGNMENT_TARGET_TYPE_VALUES,
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES,
  EMAIL_DIGEST_MODE_VALUES,
  NOTIFICATION_KIND_VALUES,
  PUSH_SUBSCRIPTION_KIND_VALUES
} from '../constants'

export const agentNotificationSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  conversationId: z.string().nullable(),
  timelineEventId: z.string().nullable(),
  kind: z.enum(NOTIFICATION_KIND_VALUES),
  title: z.string(),
  bodyPreview: z.string(),
  readAt: z.string().nullable(),
  createdAt: z.string()
})

export type AgentNotificationDto = z.infer<typeof agentNotificationSchema>

export const notificationPreferencesSchema = z.object({
  desktopEnabled: z.boolean(),
  soundEnabled: z.boolean(),
  emailDigestMode: z.enum(EMAIL_DIGEST_MODE_VALUES),
  subscribedEvents: z.array(z.enum(NOTIFICATION_KIND_VALUES))
})

export type NotificationPreferencesDto = z.infer<typeof notificationPreferencesSchema>

export const updateNotificationPreferencesSchema = notificationPreferencesSchema.partial()

export type UpdateNotificationPreferencesInput = z.infer<typeof updateNotificationPreferencesSchema>

export const registerPushSubscriptionSchema = z.object({
  kind: z.enum(PUSH_SUBSCRIPTION_KIND_VALUES).default('web_push'),
  endpointOrToken: z.string().trim().min(1).max(2048),
  p256dh: z.string().trim().max(512).nullable().optional(),
  authSecret: z.string().trim().max(512).nullable().optional(),
  deviceName: z.string().trim().max(120).nullable().optional()
})

export type RegisterPushSubscriptionInput = z.infer<typeof registerPushSubscriptionSchema>

export const pushSubscriptionSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  userId: z.string(),
  kind: z.enum(PUSH_SUBSCRIPTION_KIND_VALUES),
  endpointOrToken: z.string(),
  deviceName: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string()
})

export type PushSubscriptionDto = z.infer<typeof pushSubscriptionSchema>

export const assignmentPolicySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  name: z.string(),
  targetType: z.enum(ASSIGNMENT_TARGET_TYPE_VALUES),
  targetId: z.string().nullable(),
  distributionMode: z.enum(ASSIGNMENT_DISTRIBUTION_MODE_VALUES),
  queuePriority: z.enum(ASSIGNMENT_QUEUE_PRIORITY_VALUES),
  respectPresence: z.boolean(),
  respectCapacity: z.boolean(),
  fairAssignWindowMinutes: z.number().int().positive().nullable(),
  fairAssignCap: z.number().int().positive().nullable(),
  lastAssignedUserId: z.string().nullable(),
  enabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type AssignmentPolicyDto = z.infer<typeof assignmentPolicySchema>

export const upsertAssignmentPolicySchema = z.object({
  name: z.string().trim().min(1).max(160),
  targetType: z.enum(ASSIGNMENT_TARGET_TYPE_VALUES),
  targetId: z.string().trim().min(1).nullable().optional(),
  distributionMode: z.enum(ASSIGNMENT_DISTRIBUTION_MODE_VALUES).default('round_robin'),
  queuePriority: z.enum(ASSIGNMENT_QUEUE_PRIORITY_VALUES).default('earliest_created'),
  respectPresence: z.boolean().default(true),
  respectCapacity: z.boolean().default(true),
  fairAssignWindowMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
  fairAssignCap: z.number().int().min(1).max(500).nullable().optional(),
  enabled: z.boolean().default(true)
})

export type UpsertAssignmentPolicyInput = z.infer<typeof upsertAssignmentPolicySchema>

export const workspaceLabelSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  colorHex: z.string(),
  showInSidebar: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type WorkspaceLabelDto = z.infer<typeof workspaceLabelSchema>

export const upsertWorkspaceLabelSchema = z.object({
  title: z.string().trim().min(1).max(64),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'Slug must use lowercase letters, numbers, - or _')
    .optional(),
  description: z.string().trim().max(240).nullable().optional(),
  colorHex: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code')
    .default('#6366f1'),
  showInSidebar: z.boolean().default(true)
})

export type UpsertWorkspaceLabelInput = z.infer<typeof upsertWorkspaceLabelSchema>

export const savedViewFiltersSchema = z.object({
  view: z.string().optional(),
  status: z.enum(CONVERSATION_STATUS_VALUES).optional(),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES).optional(),
  priority: z.enum(CONVERSATION_PRIORITY_VALUES).optional(),
  assigneeId: z.string().optional(),
  teamId: z.string().optional(),
  label: z.string().optional(),
  search: z.string().optional()
})

export type SavedViewFilters = z.infer<typeof savedViewFiltersSchema>

export const savedViewSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  ownerUserId: z.string(),
  visibility: z.enum(['personal', 'workspace']),
  name: z.string(),
  filters: savedViewFiltersSchema,
  sortBy: z.enum(['last_event_at', 'created_at', 'priority']),
  sortDir: z.enum(['asc', 'desc']),
  createdAt: z.string(),
  updatedAt: z.string()
})

export type SavedViewDto = z.infer<typeof savedViewSchema>

export const upsertSavedViewSchema = z.object({
  name: z.string().trim().min(1).max(120),
  visibility: z.enum(['personal', 'workspace']).default('personal'),
  filters: savedViewFiltersSchema.default({}),
  sortBy: z.enum(['last_event_at', 'created_at', 'priority']).default('last_event_at'),
  sortDir: z.enum(['asc', 'desc']).default('desc')
})

export type UpsertSavedViewInput = z.infer<typeof upsertSavedViewSchema>

export const bulkUpdateConversationsSchema = z.object({
  conversationIds: z.array(z.string().trim().min(1)).min(1).max(100),
  status: z.enum(CONVERSATION_STATUS_VALUES).optional(),
  priority: z.enum(CONVERSATION_PRIORITY_VALUES).optional(),
  assigneeId: z.string().nullable().optional(),
  teamId: z.string().nullable().optional(),
  addLabels: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  removeLabels: z.array(z.string().trim().min(1).max(32)).max(20).optional()
})

export type BulkUpdateConversationsInput = z.infer<typeof bulkUpdateConversationsSchema>

export const sendTranscriptSchema = z.object({
  recipientEmail: z.string().trim().email('Enter a valid email address'),
  includeInternalNotes: z.boolean().default(false)
})

export type SendTranscriptInput = z.infer<typeof sendTranscriptSchema>

export const inboxUnreadCountsSchema = z.object({
  unreadNotifications: z.number().int().nonnegative(),
  unreadConversations: z.number().int().nonnegative(),
  byView: z.object({
    my_inbox: z.number().int().nonnegative(),
    participating: z.number().int().nonnegative(),
    unassigned: z.number().int().nonnegative(),
    pending_ai: z.number().int().nonnegative(),
    snoozed: z.number().int().nonnegative(),
    all_open: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative()
  })
})

export type InboxUnreadCountsDto = z.infer<typeof inboxUnreadCountsSchema>
