import {
  and,
  conversations,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import { flexibleIdSchema, generateUuidV7 } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { authenticateWorkspaceApiKey } from './service'

const paramsSchema = z.object({ workspaceId: flexibleIdSchema('workspace') })
const conversationParamsSchema = z.object({
  workspaceId: flexibleIdSchema('workspace'),
  conversationId: flexibleIdSchema('conversation')
})

async function requireScope({
  dbClients,
  workspaceId,
  authorization,
  scope
}: {
  dbClients: DbClients
  workspaceId: string
  authorization: string | null
  scope: 'conversations:read' | 'conversations:write' | 'contacts:read'
}) {
  return authenticateWorkspaceApiKey({ db: dbClients.appDb, workspaceId, authorization, scope })
}

export function createDeveloperPublicApiModule({
  dbClients,
  realtimeHub
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
}) {
  return new Elysia({ name: 'module:developer-public-api', prefix: '/api/v1/public/workspaces' })
    .get(
      '/:workspaceId/conversations',
      { params: paramsSchema },
      async ({ params, request, status }) => {
        const auth = await requireScope({
          dbClients,
          workspaceId: params.workspaceId,
          authorization: request.headers.get('authorization'),
          scope: 'conversations:read'
        })
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const base = await tx
              .select()
              .from(conversations)
              .where(eq(conversations.workspaceId, params.workspaceId))
              .orderBy(desc(conversations.lastEventAt))
              .limit(100)
            const summaries = []
            for (const row of base) {
              const summary = await loadConversationSummary({
                tx,
                workspaceId: params.workspaceId,
                conversationId: row.id
              })
              if (summary) summaries.push(summary)
            }
            return summaries
          }
        )
        return { conversations: rows }
      }
    )
    .get(
      '/:workspaceId/conversations/:conversationId',
      { params: conversationParamsSchema },
      async ({ params, request, status }) => {
        const auth = await requireScope({
          dbClients,
          workspaceId: params.workspaceId,
          authorization: request.headers.get('authorization'),
          scope: 'conversations:read'
        })
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const result = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const summary = await loadConversationSummary({
              tx,
              workspaceId: params.workspaceId,
              conversationId: params.conversationId
            })
            const events = await tx
              .select()
              .from(timelineEvents)
              .where(
                and(
                  eq(timelineEvents.workspaceId, params.workspaceId),
                  eq(timelineEvents.conversationId, params.conversationId)
                )
              )
              .orderBy(desc(timelineEvents.seqNum))
              .limit(100)
            return { summary, events }
          }
        )
        if (!result.summary) return status(404, { error: 'Conversation not found' })
        return {
          conversation: result.summary,
          events: result.events.map(mapTimelineEventRow).reverse()
        }
      }
    )
    .post(
      '/:workspaceId/conversations/:conversationId/messages',
      {
        params: conversationParamsSchema,
        body: z.object({
          bodyMarkdown: z.string().min(1).max(20000),
          visibility: z.enum(['public', 'internal']).default('public')
        })
      },
      async ({ params, body, request, status }) => {
        const auth = await requireScope({
          dbClients,
          workspaceId: params.workspaceId,
          authorization: request.headers.get('authorization'),
          scope: 'conversations:write'
        })
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const created = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const seqNum = await allocateWorkspaceSeq({ tx, workspaceId: params.workspaceId })
            const eventId = generateUuidV7()
            const now = new Date()
            const [event] = await tx
              .insert(timelineEvents)
              .values({
                id: eventId,
                workspaceId: params.workspaceId,
                conversationId: params.conversationId,
                seqNum,
                actorType: 'system',
                actorId: null,
                actorName: 'Subiza API',
                eventType: body.visibility === 'public' ? 'message' : 'internal_note',
                visibility: body.visibility,
                bodyMarkdown: body.bodyMarkdown,
                channelMetaJson: { apiKeyId: auth.apiKeyId },
                createdAt: now
              })
              .returning()
            await tx
              .update(conversations)
              .set({ lastEventId: eventId, lastEventAt: now, updatedAt: now })
              .where(
                and(
                  eq(conversations.workspaceId, params.workspaceId),
                  eq(conversations.id, params.conversationId)
                )
              )
            const summary = await loadConversationSummary({
              tx,
              workspaceId: params.workspaceId,
              conversationId: params.conversationId
            })
            return { event, summary }
          }
        )
        if (!created.event) return status(404, { error: 'Conversation not found' })
        const event = mapTimelineEventRow(created.event)
        await realtimeHub.publishTimelineEvent({ workspaceId: params.workspaceId, event })
        if (created.summary)
          await realtimeHub.publishConversationUpdated({
            workspaceId: params.workspaceId,
            conversation: created.summary
          })
        return { event }
      }
    )
}
