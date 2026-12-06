import { z } from 'zod'
import { conversationSummarySchema, timelineEventSchema } from './conversation'
import { agentNotificationSchema } from './notifications'

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('sync'),
    lastSeq: z.number().int().nonnegative()
  }),
  z.object({
    type: z.literal('conversation.subscribe'),
    conversationId: z.string().min(1)
  }),
  z.object({
    type: z.literal('conversation.unsubscribe'),
    conversationId: z.string().min(1)
  }),
  z.object({
    type: z.literal('presence.viewing'),
    conversationId: z.string().nullable()
  }),
  z.object({
    type: z.literal('presence.typing'),
    conversationId: z.string().min(1),
    isTyping: z.boolean()
  }),
  z.object({
    type: z.literal('message.read'),
    conversationId: z.string().min(1),
    seqNum: z.number().int().nonnegative()
  }),
  z.object({
    type: z.literal('ping')
  })
])

export type WsClientMessage = z.infer<typeof wsClientMessageSchema>

export const presenceUserSchema = z.object({
  userId: z.string(),
  name: z.string(),
  actorType: z.enum(['agent', 'contact']),
  updatedAt: z.number().int()
})

export type PresenceUserDto = z.infer<typeof presenceUserSchema>

export const wsServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('timeline.event.created'),
    event: timelineEventSchema
  }),
  z.object({
    type: z.literal('conversation.updated'),
    conversation: conversationSummarySchema
  }),
  z.object({
    type: z.literal('presence.viewing'),
    conversationId: z.string(),
    viewers: z.array(presenceUserSchema)
  }),
  z.object({
    type: z.literal('presence.typing'),
    conversationId: z.string(),
    typers: z.array(presenceUserSchema)
  }),
  z.object({
    type: z.literal('presence.support'),
    online: z.boolean(),
    onlineAgents: z.number().int().nonnegative()
  }),
  z.object({
    type: z.literal('ai.token.delta'),
    conversationId: z.string(),
    turnId: z.string(),
    delta: z.string(),
    done: z.boolean().optional()
  }),
  z.object({
    type: z.literal('tool.approval.requested'),
    conversationId: z.string(),
    approvalId: z.string(),
    toolName: z.string(),
    serverName: z.string().optional()
  }),
  z.object({
    type: z.literal('notification.created'),
    notification: agentNotificationSchema
  }),
  z.object({
    type: z.literal('message.read'),
    conversationId: z.string(),
    seqNum: z.number().int().nonnegative(),
    readerType: z.enum(['agent', 'contact']),
    readAt: z.string()
  }),
  z.object({
    type: z.literal('message.delivery'),
    conversationId: z.string(),
    eventId: z.string(),
    deliveryStatus: z.enum(['sent', 'delivered', 'read', 'failed']),
    deliveredAt: z.string().nullable().optional(),
    readAt: z.string().nullable().optional()
  }),
  z.object({
    type: z.literal('sync.batch'),
    events: z.array(timelineEventSchema),
    lastSeq: z.number().int().nonnegative()
  }),
  z.object({
    type: z.literal('sync.required'),
    reason: z.string()
  }),
  z.object({
    type: z.literal('pong'),
    timestamp: z.number().int()
  }),
  z.object({
    type: z.literal('error'),
    message: z.string()
  })
])

export type WsServerMessage = z.infer<typeof wsServerMessageSchema>
