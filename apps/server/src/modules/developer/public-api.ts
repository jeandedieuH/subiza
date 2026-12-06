import {
  and,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  users,
  withWorkspace
} from '@subiza/db'
import {
  type ConversationChannel,
  type ConversationPriority,
  type ConversationStatus,
  flexibleIdSchema,
  generateUuidV7,
  toPublicId
} from '@subiza/shared'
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
              .select({
                conv: conversations,
                contactName: contacts.name,
                contactEmail: contacts.primaryEmail,
                assigneeName: users.name
              })
              .from(conversations)
              .innerJoin(contacts, eq(conversations.contactId, contacts.id))
              .leftJoin(users, eq(conversations.assigneeId, users.id))
              .where(eq(conversations.workspaceId, params.workspaceId))
              .orderBy(desc(conversations.lastEventAt))
              .limit(100)
            return base.map((row) => ({
              id: toPublicId('conversation', row.conv.id),
              workspaceId: toPublicId('workspace', row.conv.workspaceId),
              contactId: toPublicId('contact', row.conv.contactId),
              contactName: row.contactName,
              contactEmail: row.contactEmail,
              channel: row.conv.channel as ConversationChannel,
              status: row.conv.status as ConversationStatus,
              priority: row.conv.priority as ConversationPriority,
              assigneeId: row.conv.assigneeId ? toPublicId('user', row.conv.assigneeId) : null,
              assigneeName: row.assigneeName ?? null,
              teamId: row.conv.teamId ? toPublicId('team', row.conv.teamId) : null,
              subject: row.conv.subject,
              tags: row.conv.tagsText ?? [],
              snoozedUntil: row.conv.snoozedUntil ? row.conv.snoozedUntil.toISOString() : null,
              lastEventId: row.conv.lastEventId ? toPublicId('event', row.conv.lastEventId) : null,
              lastEventAt: row.conv.lastEventAt ? row.conv.lastEventAt.toISOString() : null,
              lastEventPreview: row.conv.lastEventPreview,
              createdAt: row.conv.createdAt.toISOString(),
              updatedAt: row.conv.updatedAt.toISOString()
            }))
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
            const [conv] = await tx
              .select({ id: conversations.id, lastEventPreview: conversations.lastEventPreview })
              .from(conversations)
              .where(
                and(
                  eq(conversations.workspaceId, params.workspaceId),
                  eq(conversations.id, params.conversationId)
                )
              )
              .limit(1)
            if (!conv) return null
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
            const nextPreview =
              body.visibility === 'public'
                ? body.bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 140)
                : conv.lastEventPreview
            await tx
              .update(conversations)
              .set({
                lastEventId: eventId,
                lastEventAt: now,
                lastEventPreview: nextPreview,
                updatedAt: now
              })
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
        if (!created?.event) return status(404, { error: 'Conversation not found' })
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
