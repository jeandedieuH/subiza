import {
  agentNotificationSchema,
  flexibleIdSchema,
  inboxUnreadCountsSchema,
  notificationPreferencesSchema,
  pushSubscriptionSchema,
  registerPushSubscriptionSchema,
  updateNotificationPreferencesSchema
} from '@subiza/shared'
import { z } from 'zod'

export const NotificationModel = {
  workspaceParams: z.object({
    workspaceId: flexibleIdSchema('workspace')
  }),
  notificationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    notificationId: flexibleIdSchema('notification')
  }),
  subscriptionParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    subscriptionId: z.string().uuid()
  }),
  conversationParams: z.object({
    workspaceId: flexibleIdSchema('workspace'),
    conversationId: flexibleIdSchema('conversation')
  }),
  listQuery: z.object({
    unreadOnly: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((val) => val === true || val === 'true'),
    limit: z.coerce.number().int().min(1).max(100).default(40)
  }),
  listResponse: z.object({
    notifications: z.array(agentNotificationSchema),
    unreadCount: z.number().int().nonnegative()
  }),
  notificationResponse: z.object({
    notification: agentNotificationSchema
  }),
  preferencesResponse: z.object({
    preferences: notificationPreferencesSchema
  }),
  updatePreferencesBody: updateNotificationPreferencesSchema,
  registerPushBody: registerPushSubscriptionSchema,
  pushSubscriptionResponse: z.object({
    subscription: pushSubscriptionSchema
  }),
  vapidKeyResponse: z.object({
    publicKey: z.string().nullable()
  }),
  unreadCountsResponse: inboxUnreadCountsSchema,
  markConversationReadBody: z.object({
    lastReadSeq: z.number().int().nonnegative().optional()
  }),
  okResponse: z.object({
    ok: z.literal(true)
  }),
  errorResponse: z.object({
    error: z.string()
  })
}
