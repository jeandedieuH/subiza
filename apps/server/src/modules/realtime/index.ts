import { type SubizaAuth, verifyWidgetToken } from '@subiza/auth'
import { and, conversations, type DbClients, eq, withWorkspace } from '@subiza/db'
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
import type { RealtimeHub, RealtimeSocket } from '../../libs/realtime-hub'
import { getEventsSinceSeq } from '../conversations/service'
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
  ): Promise<{ conversationId: string; contactId: string | null }> {
    const { uuid, publicId } = normalizeConversationId(rawConversationId)
    if (!uuid) return { conversationId: publicId, contactId: null }

    const cacheKey = `${workspaceId}:${uuid}`
    const cached = conversationContactCache.get(cacheKey)
    if (cached) return { conversationId: publicId, contactId: cached }

    const contactId = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [row] = await tx
        .select({ contactId: conversations.contactId })
        .from(conversations)
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, uuid)))
        .limit(1)
      return row ? toPublicId('contact', row.contactId) : null
    })

    if (contactId) {
      if (conversationContactCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = conversationContactCache.keys().next().value
        if (oldestKey) conversationContactCache.delete(oldestKey)
      }
      conversationContactCache.set(cacheKey, contactId)
    }

    return { conversationId: publicId, contactId }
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
        workspaceId: flexibleIdSchema('workspace')
      }),
      async beforeHandle({ request, query, status }) {
        const session = await auth.api.getSession({ headers: request.headers })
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
        // Re-read session from upgrade request headers so socket metadata is never spoofable
        const headers = ws.request.headers
        const session = await auth.api.getSession({ headers })
        if (!session) {
          ws.close(1008, 'Unauthorized')
          return
        }

        const workspaceId = ws.query.workspaceId
        const meta: AgentSocketMeta = {
          workspaceId,
          userId: session.user.id,
          userName: session.user.name
        }
        agentMetaBySocketId.set(ws.id, meta)
        realtimeHub.registerAgent({
          socket: adaptSocket(ws),
          workspaceId: meta.workspaceId,
          userId: meta.userId,
          userName: meta.userName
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
          realtimeHub.subscribeConversation(ws.id, msg.conversationId)
          return
        }

        if (msg.type === 'conversation.unsubscribe') {
          realtimeHub.unsubscribeConversation(ws.id, msg.conversationId)
          return
        }

        if (msg.type === 'presence.viewing') {
          realtimeHub.setAgentViewing({
            socketId: ws.id,
            conversationId: msg.conversationId
          })
          return
        }

        if (msg.type === 'presence.typing') {
          const { conversationId, contactId } = await resolveConversationContact(
            meta.workspaceId,
            msg.conversationId
          )
          realtimeHub.setTyping({
            workspaceId: meta.workspaceId,
            conversationId,
            userId: meta.userId,
            name: meta.userName,
            actorType: 'agent',
            isTyping: msg.isTyping,
            contactId: contactId ?? undefined
          })
          return
        }

        if (msg.type === 'sync') {
          const syncResult = await getEventsSinceSeq({
            dbClients,
            workspaceId: meta.workspaceId,
            lastSeq: msg.lastSeq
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
      beforeHandle({ query, status }) {
        const claims = verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token: query.token })
        if (!claims) return status(401, { error: 'Invalid or expired widget token' })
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
          const { publicId: conversationId } = normalizeConversationId(msg.conversationId)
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

        if (msg.type === 'sync') {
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
                events: syncResult.events,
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
