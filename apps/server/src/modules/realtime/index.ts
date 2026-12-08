import { type SubizaAuth, verifyWidgetToken } from '@subiza/auth'
import {
  and,
  conversations,
  type DbClients,
  eq,
  inArray,
  isNull,
  lte,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  flexibleIdSchema,
  isValidUuid,
  safeParsePublicId,
  toPublicId,
  type WsServerMessage,
  wsClientMessageSchema
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { websocket } from 'elysia/websocket'
import { z } from 'zod'
import { type RealtimeHub, type RealtimeSocket, toWidgetMessage } from '../../libs/realtime-hub'
import { getEventsSinceSeq } from '../conversations/service'
import {
  buildConversationVisibilityFilter,
  canViewConversation,
  type ResolvedMemberPermissions,
  resolveMemberPermissions
} from '../workspaces/permissions'
import { requireWorkspaceAccess } from '../workspaces/service'

export interface CreateRealtimeModuleInput {
  dbClients: DbClients
  auth: SubizaAuth
  env: AppEnv
  realtimeHub: RealtimeHub
}

interface AgentSocketMeta {
  workspaceId: string
  userId: string
  userName: string
  permissions: ResolvedMemberPermissions
}

interface WidgetSocketMeta {
  workspaceId: string
  contactId: string
}

function adaptSocket(ws: {
  id: string
  send: (data: string) => unknown
  close: (code?: number, reason?: string) => void
  raw?: { getBufferedAmount?: () => number }
}): RealtimeSocket {
  return {
    id: ws.id,
    send: (data: string) => {
      ws.send(data)
    },
    close: (code?: number, reason?: string) => ws.close(code, reason),
    getBufferedAmount: () => ws.raw?.getBufferedAmount?.() ?? 0
  }
}

export function createRealtimeModule({
  dbClients,
  auth,
  env,
  realtimeHub
}: CreateRealtimeModuleInput) {
  const agentMetaBySocketId = new Map<string, AgentSocketMeta>()
  const widgetMetaBySocketId = new Map<string, WidgetSocketMeta>()
  const conversationContactCache = new Map<string, string>()
  const MAX_CACHE_ENTRIES = 5000

  function normalizeConversationId(rawId: string): { uuid: string | null; publicId: string } {
    const uuid =
      safeParsePublicId('conversation', rawId) ?? (isValidUuid(rawId) ? rawId.toLowerCase() : null)
    return {
      uuid,
      publicId: uuid ? toPublicId('conversation', uuid) : rawId
    }
  }

  async function resolveConversationContact(
    workspaceId: string,
    rawConversationId: string
  ): Promise<{
    conversationId: string
    contactId: string | null
    assigneeId: string | null
    teamId: string | null
    channel: string | null
    exists: boolean
  }> {
    const { uuid, publicId } = normalizeConversationId(rawConversationId)
    if (!uuid) {
      return {
        conversationId: publicId,
        contactId: null,
        assigneeId: null,
        teamId: null,
        channel: null,
        exists: false
      }
    }

    const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [found] = await tx
        .select({
          contactId: conversations.contactId,
          assigneeId: conversations.assigneeId,
          teamId: conversations.teamId,
          channel: conversations.channel
        })
        .from(conversations)
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, uuid)))
        .limit(1)
      return found ?? null
    })

    if (row) {
      const contactId = toPublicId('contact', row.contactId)
      const cacheKey = `${workspaceId}:${uuid}`
      if (conversationContactCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = conversationContactCache.keys().next().value
        if (oldestKey) conversationContactCache.delete(oldestKey)
      }
      conversationContactCache.set(cacheKey, contactId)
      return {
        conversationId: publicId,
        contactId,
        assigneeId: row.assigneeId,
        teamId: row.teamId,
        channel: row.channel,
        exists: true
      }
    }

    return {
      conversationId: publicId,
      contactId: null,
      assigneeId: null,
      teamId: null,
      channel: null,
      exists: false
    }
  }

  async function markConversationRead({
    workspaceId,
    conversationUuid,
    conversationPublicId,
    seqNum,
    readerType,
    contactId
  }: {
    workspaceId: string
    conversationUuid: string
    conversationPublicId: string
    seqNum: number
    readerType: 'agent' | 'contact'
    contactId?: string | undefined
  }) {
    const readAt = new Date()
    const actorTypes = readerType === 'contact' ? ['agent', 'ai_agent'] : ['contact']
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      tx
        .update(timelineEvents)
        .set({ readAt, deliveryStatus: 'read' })
        .where(
          and(
            eq(timelineEvents.workspaceId, workspaceId),
            eq(timelineEvents.conversationId, conversationUuid),
            lte(timelineEvents.seqNum, seqNum),
            isNull(timelineEvents.readAt),
            eq(timelineEvents.visibility, 'public'),
            // Use inArray instead of raw ANY(${actorTypes}) so Drizzle expands a valid SQL IN list
            inArray(timelineEvents.actorType, actorTypes)
          )
        )
    )
    await realtimeHub.publishMessageRead({
      workspaceId,
      conversationId: conversationPublicId,
      seqNum,
      readerType,
      readAt: readAt.toISOString(),
      contactId
    })
  }

  return new Elysia({ name: 'module:realtime' })
    .use(
      websocket({
        idleTimeout: 60,
        maxPayloadLength: 64 * 1024,
        backpressureLimit: 512 * 1024,
        closeOnBackpressureLimit: true
      })
    )
    .ws('/ws/agent', {
      query: z.object({
        workspaceId: flexibleIdSchema('workspace'),
        token: z.string().min(1).optional()
      }),
      async beforeHandle({ request, query, status }) {
        const headers = new Headers(request.headers)
        if (query.token && !headers.get('authorization')) {
          headers.set('authorization', `Bearer ${query.token}`)
        }
        const session = await auth.api.getSession({ headers })
        if (!session) return status(401, { error: 'Unauthorized' })

        const access = await requireWorkspaceAccess({
          db: dbClients.appDb,
          workspaceId: query.workspaceId,
          userId: session.user.id,
          requiredRole: 'viewer'
        })
        if (!access) return status(403, { error: 'Forbidden' })
      },
      async open(ws) {
        // Re-read session from upgrade request headers (or fallback token query) so socket metadata is never spoofable
        const headers = new Headers(ws.request.headers)
        if (ws.query.token && !headers.get('authorization')) {
          headers.set('authorization', `Bearer ${ws.query.token}`)
        }
        const session = await auth.api.getSession({ headers })
        if (!session) {
          ws.close(1008, 'Unauthorized')
          return
        }

        const workspaceId = ws.query.workspaceId
        const permissions = await resolveMemberPermissions({
          db: dbClients.appDb,
          workspaceId,
          userId: session.user.id,
          requiredRole: 'viewer'
        })
        if (!permissions) {
          ws.close(1008, 'Forbidden')
          return
        }

        const meta: AgentSocketMeta = {
          workspaceId,
          userId: session.user.id,
          userName: session.user.name,
          permissions
        }
        agentMetaBySocketId.set(ws.id, meta)
        realtimeHub.registerAgent({
          socket: adaptSocket(ws),
          workspaceId: meta.workspaceId,
          userId: meta.userId,
          userName: meta.userName,
          permissions: {
            userId: permissions.userId,
            conversationScope: permissions.conversationScope,
            teamIds: permissions.teamIds,
            allowedChannelIds: permissions.allowedChannelIds
          }
        })
      },
      async message(ws, rawMessage) {
        const meta = agentMetaBySocketId.get(ws.id)
        if (!meta) return

        const payload =
          typeof rawMessage === 'string'
            ? (() => {
                try {
                  return JSON.parse(rawMessage) as unknown
                } catch {
                  return null
                }
              })()
            : rawMessage

        const parsed = wsClientMessageSchema.safeParse(payload)
        if (!parsed.success) {
          const errMsg: WsServerMessage = { type: 'error', message: 'Invalid WebSocket message' }
          ws.send(JSON.stringify(errMsg))
          return
        }

        const msg = parsed.data
        if (msg.type === 'ping') {
          const pong: WsServerMessage = { type: 'pong', timestamp: Date.now() }
          ws.send(JSON.stringify(pong))
          return
        }

        if (msg.type === 'conversation.subscribe') {
          const resolved = await resolveConversationContact(meta.workspaceId, msg.conversationId)
          if (!resolved.exists || !canViewConversation(meta.permissions, resolved)) return
          realtimeHub.subscribeConversation(ws.id, resolved.conversationId)
          return
        }

        if (msg.type === 'conversation.unsubscribe') {
          realtimeHub.unsubscribeConversation(ws.id, msg.conversationId)
          return
        }

        if (msg.type === 'presence.viewing') {
          if (msg.conversationId === null) {
            realtimeHub.setAgentViewing({ socketId: ws.id, conversationId: null })
            return
          }
          const resolved = await resolveConversationContact(meta.workspaceId, msg.conversationId)
          if (!resolved.exists || !canViewConversation(meta.permissions, resolved)) return
          realtimeHub.setAgentViewing({
            socketId: ws.id,
            conversationId: resolved.conversationId
          })
          return
        }

        if (msg.type === 'presence.typing') {
          const resolved = await resolveConversationContact(meta.workspaceId, msg.conversationId)
          if (!resolved.exists || !canViewConversation(meta.permissions, resolved)) return
          realtimeHub.setTyping({
            workspaceId: meta.workspaceId,
            conversationId: resolved.conversationId,
            userId: meta.userId,
            name: meta.userName,
            actorType: 'agent',
            isTyping: msg.isTyping,
            contactId: resolved.contactId ?? undefined
          })
          return
        }

        if (msg.type === 'sync') {
          const visibilityFilter = buildConversationVisibilityFilter(meta.permissions, {
            assigneeId: conversations.assigneeId,
            teamId: conversations.teamId,
            channel: conversations.channel
          })
          const syncResult = await getEventsSinceSeq({
            dbClients,
            workspaceId: meta.workspaceId,
            lastSeq: msg.lastSeq,
            visibilityFilter
          })
          const reply: WsServerMessage = syncResult.syncRequired
            ? { type: 'sync.required', reason: 'Gap exceeds 500 events' }
            : {
                type: 'sync.batch',
                events: syncResult.events,
                lastSeq: syncResult.lastSeq
              }
          ws.send(JSON.stringify(reply))
        }
      },
      close(ws) {
        agentMetaBySocketId.delete(ws.id)
        realtimeHub.unregisterAgent(ws.id)
      }
    })
    .ws('/ws/widget', {
      query: z.object({
        token: z.string().min(1)
      }),
      async beforeHandle({ query, status }) {
        const claims = verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token: query.token })
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })

        const active = await withWorkspace(
          { db: dbClients.appDb, workspaceId: claims.workspaceId },
          async (tx) => {
            const [wsRow] = await tx
              .select({ status: workspaces.status })
              .from(workspaces)
              .where(eq(workspaces.id, claims.workspaceId))
              .limit(1)
            return wsRow?.status === 'active'
          }
        )
        if (!active) return status(403, { error: 'Workspace is suspended' })
      },
      open(ws) {
        const token = ws.query.token
        const claims = verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token })
        if (!claims) {
          ws.close(1008, 'Unauthorized')
          return
        }

        const meta: WidgetSocketMeta = {
          workspaceId: claims.workspaceId,
          contactId: claims.contactId
        }
        widgetMetaBySocketId.set(ws.id, meta)
        realtimeHub.registerWidget({
          socket: adaptSocket(ws),
          workspaceId: meta.workspaceId,
          contactId: toPublicId('contact', claims.contactId),
          contactName: 'Visitor'
        })
      },
      async message(ws, rawMessage) {
        const meta = widgetMetaBySocketId.get(ws.id)
        if (!meta) return

        const payload =
          typeof rawMessage === 'string'
            ? (() => {
                try {
                  return JSON.parse(rawMessage) as unknown
                } catch {
                  return null
                }
              })()
            : rawMessage

        const parsed = wsClientMessageSchema.safeParse(payload)
        if (!parsed.success) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid WebSocket message' }))
          return
        }

        const msg = parsed.data
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }))
          return
        }

        if (msg.type === 'presence.typing') {
          const { uuid, publicId: conversationId } = normalizeConversationId(msg.conversationId)
          if (!uuid) return
          const resolved = await resolveConversationContact(meta.workspaceId, uuid)
          const contactPublicId = toPublicId('contact', meta.contactId)
          if (!resolved.exists || resolved.contactId !== contactPublicId) return

          realtimeHub.setTyping({
            workspaceId: meta.workspaceId,
            conversationId,
            userId: meta.contactId,
            name: 'Visitor',
            actorType: 'contact',
            isTyping: msg.isTyping
          })
          return
        }

        if (msg.type === 'message.read') {
          const { uuid, publicId: conversationId } = normalizeConversationId(msg.conversationId)
          if (!uuid) return
          const resolved = await resolveConversationContact(meta.workspaceId, uuid)
          const contactPublicId = toPublicId('contact', meta.contactId)
          if (!resolved.exists || resolved.contactId !== contactPublicId) return
          await markConversationRead({
            workspaceId: meta.workspaceId,
            conversationUuid: uuid,
            conversationPublicId: conversationId,
            seqNum: msg.seqNum,
            readerType: 'contact',
            contactId: contactPublicId
          })
          return
        }

        if (msg.type === 'sync') {
          // Clear cached contact lookups on sync so merged contacts reflect their canonical ID
          conversationContactCache.clear()
          const syncResult = await getEventsSinceSeq({
            dbClients,
            workspaceId: meta.workspaceId,
            lastSeq: msg.lastSeq,
            contactId: meta.contactId
          })
          if (syncResult.syncRequired) {
            ws.send(JSON.stringify({ type: 'sync.required', reason: 'Gap exceeds 500 events' }))
          } else {
            ws.send(
              JSON.stringify({
                type: 'sync.batch',
                events: syncResult.events.map(toWidgetMessage),
                lastSeq: syncResult.lastSeq
              })
            )
          }
        }
      },
      close(ws) {
        widgetMetaBySocketId.delete(ws.id)
        realtimeHub.unregisterWidget(ws.id)
      }
    })
}
