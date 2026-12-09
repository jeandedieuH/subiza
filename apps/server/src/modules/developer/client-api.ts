import { signWidgetToken, verifyWidgetToken } from '@subiza/auth'
import {
  and,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  isNull,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema, toPublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { listWidgetConversationMessages, sendWidgetMessage } from '../widget/service'
import { authenticateWorkspaceApiKey } from './service'

const workspaceParams = z.object({ workspaceId: flexibleIdSchema('workspace') })
const conversationParams = z.object({ conversationId: flexibleIdSchema('conversation') })
const errorModel = z.object({ error: z.string() })

function bearer(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')
  return match?.[1] ?? null
}

/**
 * Headless customer-client API for bespoke widgets and mobile apps. Workspace backend systems
 * mint short-lived HMAC contact tokens through the API-key endpoint; end-user clients then use
 * only those tokens and never gain workspace-wide API-key privileges.
 */
export function createHeadlessClientApiModule({
  dbClients,
  env,
  realtimeHub
}: {
  dbClients: DbClients
  env: AppEnv
  realtimeHub: RealtimeHub
}) {
  const tokenRoutes = new Elysia({
    name: 'module:client-token-api',
    prefix: '/api/v1/public/workspaces'
  }).post(
    '/:workspaceId/client-tokens',
    {
      params: workspaceParams,
      body: z.object({
        contactId: z.string().min(1),
        ttlSeconds: z
          .number()
          .int()
          .min(300)
          .max(60 * 60 * 24 * 30)
          .default(60 * 60 * 24)
      }),
      response: {
        201: z.object({ token: z.string(), expiresInSeconds: z.number() }),
        401: errorModel,
        404: errorModel
      }
    },
    async ({ params, body, request, status }) => {
      const auth = await authenticateWorkspaceApiKey({
        db: dbClients.appDb,
        workspaceId: params.workspaceId,
        authorization: request.headers.get('authorization'),
        scope: 'contacts:write'
      })
      if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
      const contactUuid = body.contactId.replace(/^[a-z]+_/i, '').toLowerCase()
      const [contact] = await withWorkspace(
        { db: dbClients.appDb, workspaceId: params.workspaceId },
        async (tx) =>
          tx
            .select({ id: contacts.id })
            .from(contacts)
            .where(
              and(
                eq(contacts.workspaceId, params.workspaceId),
                eq(contacts.id, contactUuid),
                isNull(contacts.mergedIntoContactId)
              )
            )
            .limit(1)
      )
      if (!contact) return status(404, { error: 'Contact not found' })
      return status(201, {
        token: signWidgetToken({
          secret: env.BETTER_AUTH_SECRET,
          payload: {
            workspaceId: params.workspaceId,
            contactId: contact.id,
            ttlSeconds: body.ttlSeconds
          }
        }),
        expiresInSeconds: body.ttlSeconds
      })
    }
  )

  function clientClaims(request: Request) {
    const token = bearer(request)
    return token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
  }

  const clientRoutes = new Elysia({ name: 'module:headless-client-api', prefix: '/api/v1/client' })
    .get('/conversations', async ({ request, status }) => {
      const clientAuth = clientClaims(request)
      if (!clientAuth) return status(401, { error: 'Invalid or expired client token' })
      const rows = await withWorkspace(
        { db: dbClients.appDb, workspaceId: clientAuth.workspaceId },
        async (tx) =>
          tx
            .select()
            .from(conversations)
            .where(
              and(
                eq(conversations.workspaceId, clientAuth.workspaceId),
                eq(conversations.contactId, clientAuth.contactId)
              )
            )
            .orderBy(desc(conversations.lastEventAt))
            .limit(100)
      )
      return {
        conversations: rows.map((row) => ({
          id: toPublicId('conversation', row.id),
          channel: row.channel,
          status: row.status,
          priority: row.priority,
          subject: row.subject,
          lastEventAt: row.lastEventAt?.toISOString() ?? null,
          lastEventPreview: row.lastEventPreview,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString()
        }))
      }
    })
    .post(
      '/conversations',
      {
        body: z.object({
          subject: z.string().trim().max(200).optional(),
          bodyMarkdown: z.string().trim().min(1).max(10_000),
          attachmentIds: z.array(z.string()).max(5).optional()
        })
      },
      async ({ request, body, status }) => {
        const clientAuth = clientClaims(request)
        if (!clientAuth) return status(401, { error: 'Invalid or expired client token' })
        const result = await sendWidgetMessage({
          dbClients,
          realtimeHub,
          env,
          workspaceId: clientAuth.workspaceId,
          contactId: clientAuth.contactId,
          input: {
            bodyMarkdown: body.bodyMarkdown,
            ...(body.subject ? { subject: body.subject } : {}),
            ...(body.attachmentIds ? { attachmentIds: body.attachmentIds } : {})
          }
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/conversations/:conversationId/messages',
      { params: conversationParams },
      async ({ request, params, status }) => {
        const clientAuth = clientClaims(request)
        if (!clientAuth) return status(401, { error: 'Invalid or expired client token' })
        const result = await listWidgetConversationMessages({
          dbClients,
          workspaceId: clientAuth.workspaceId,
          contactId: clientAuth.contactId,
          conversationId: params.conversationId
        })
        if (!result) return status(404, { error: 'Conversation not found' })
        return result
      }
    )
    .post(
      '/conversations/:conversationId/messages',
      {
        params: conversationParams,
        body: z.object({
          bodyMarkdown: z.string().trim().max(10_000).default(''),
          attachmentIds: z.array(z.string()).max(5).optional(),
          replyToEventId: z.string().trim().min(1).optional()
        })
      },
      async ({ request, params, body, status }) => {
        const clientAuth = clientClaims(request)
        if (!clientAuth) return status(401, { error: 'Invalid or expired client token' })
        const result = await sendWidgetMessage({
          dbClients,
          realtimeHub,
          env,
          workspaceId: clientAuth.workspaceId,
          contactId: clientAuth.contactId,
          input: {
            conversationId: params.conversationId,
            bodyMarkdown: body.bodyMarkdown,
            ...(body.attachmentIds ? { attachmentIds: body.attachmentIds } : {}),
            ...(body.replyToEventId ? { replyToEventId: body.replyToEventId } : {})
          }
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )

  // The runtime route tree is complete, but exposing the fully materialized Elysia generic
  // here pushes the already-large root app type over TS2589. Keep the module opaque at the
  // type boundary; runtime registration is unaffected by this assertion.
  return new Elysia({ name: 'module:client-apis' })
    .use(tokenRoutes)
    .use(clientRoutes) as unknown as Elysia
}
