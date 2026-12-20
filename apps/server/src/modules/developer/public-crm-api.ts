import {
  and,
  companies,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { flexibleIdSchema, generateUuidV7, toPublicId } from '@subiza/shared'
import { Elysia } from 'elysia'
import { z } from 'zod'
import { reserveConversationQuota, resolveWorkspaceEntitlement } from '../../libs/entitlements'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary } from '../conversations/service'
import { authenticateWorkspaceApiKey } from './service'

const paramsSchema = z.object({ workspaceId: flexibleIdSchema('workspace') })

function stripPublicPrefix(value: string) {
  return value.replace(/^[a-z]+_/i, '').toLowerCase()
}

function mapCompany(row: typeof companies.$inferSelect) {
  return {
    id: toPublicId('company', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    domain: row.domain,
    description: row.description,
    logoUrl: row.logoUrl,
    attributes: row.attributesJson,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapContact(row: typeof contacts.$inferSelect) {
  return {
    id: toPublicId('contact', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    companyId: row.companyId ? toPublicId('company', row.companyId) : null,
    name: row.name,
    primaryEmail: row.primaryEmail,
    phone: row.phone,
    locale: row.locale,
    timezone: row.timezone,
    avatarUrl: row.avatarUrl,
    location: row.location,
    socialProfiles: row.socialProfilesJson,
    attributes: row.attributesJson,
    blockedAt: row.blockedAt?.toISOString() ?? null,
    blockedReason: row.blockedReason,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

/**
 * CRM/write-oriented expansion of the API-key public REST surface. It intentionally uses the
 * same workspace-scoped transaction helper as internal modules so RLS enforcement stays uniform.
 */
export function createDeveloperCrmPublicApiModule({
  dbClients,
  env
}: {
  dbClients: DbClients
  env?: AppEnv | undefined
}) {
  async function requireScope(
    request: Request,
    workspaceId: string,
    scope: Parameters<typeof authenticateWorkspaceApiKey>[0]['scope']
  ) {
    return authenticateWorkspaceApiKey({
      db: dbClients.appDb,
      workspaceId,
      authorization: request.headers.get('authorization'),
      scope
    })
  }

  const routes = new Elysia({
    name: 'module:developer-crm-public-api',
    prefix: '/api/v1/public/workspaces'
  })
    .get(
      '/:workspaceId/contacts',
      {
        params: paramsSchema,
        query: z.object({
          search: z.string().trim().max(200).optional(),
          limit: z.coerce.number().int().min(1).max(100).default(50)
        })
      },
      async ({ params, query, request, status }) => {
        const auth = await requireScope(request, params.workspaceId, 'contacts:read')
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const result = await tx
              .select()
              .from(contacts)
              .where(eq(contacts.workspaceId, params.workspaceId))
              .orderBy(desc(contacts.lastSeenAt))
              .limit(query.limit)
            const term = query.search?.trim().toLowerCase()
            if (!term) return result
            return result.filter((row) =>
              [row.name, row.primaryEmail, row.phone].some((value) =>
                value?.toLowerCase().includes(term)
              )
            )
          }
        )
        return { contacts: rows.map(mapContact) }
      }
    )
    .post(
      '/:workspaceId/contacts',
      {
        params: paramsSchema,
        body: z.object({
          name: z.string().trim().max(120).optional(),
          primaryEmail: z.string().email().optional(),
          phone: z.string().trim().max(40).optional(),
          locale: z.string().trim().max(16).optional(),
          timezone: z.string().trim().max(80).optional(),
          companyId: z.string().optional(),
          attributes: z.record(z.string(), z.unknown()).optional()
        })
      },
      async ({ params, body, request, status }) => {
        const auth = await requireScope(request, params.workspaceId, 'contacts:write')
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const now = new Date()
        const [row] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .insert(contacts)
              .values({
                id: generateUuidV7(),
                workspaceId: params.workspaceId,
                companyId: body.companyId ? stripPublicPrefix(body.companyId) : null,
                name: body.name ?? null,
                primaryEmail: body.primaryEmail ?? null,
                phone: body.phone ?? null,
                locale: body.locale ?? 'en',
                timezone: body.timezone ?? null,
                attributesJson: body.attributes ?? {},
                firstSeenAt: now,
                lastSeenAt: now,
                createdAt: now,
                updatedAt: now
              })
              .returning()
        )
        if (!row) return status(422, { error: 'Could not create contact' })
        return status(201, { contact: mapContact(row) })
      }
    )
    .get(
      '/:workspaceId/companies',
      { params: paramsSchema },
      async ({ params, request, status }) => {
        const auth = await requireScope(request, params.workspaceId, 'companies:read')
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .select()
              .from(companies)
              .where(eq(companies.workspaceId, params.workspaceId))
              .orderBy(desc(companies.updatedAt))
              .limit(100)
        )
        return { companies: rows.map(mapCompany) }
      }
    )
    .post(
      '/:workspaceId/companies',
      {
        params: paramsSchema,
        body: z.object({
          name: z.string().trim().min(1).max(160),
          domain: z.string().trim().max(200).optional(),
          description: z.string().trim().max(2000).optional(),
          logoUrl: z.string().url().optional(),
          attributes: z.record(z.string(), z.unknown()).optional()
        })
      },
      async ({ params, body, request, status }) => {
        const auth = await requireScope(request, params.workspaceId, 'companies:write')
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const [row] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .insert(companies)
              .values({
                id: generateUuidV7(),
                workspaceId: params.workspaceId,
                name: body.name,
                domain: body.domain ?? null,
                description: body.description ?? null,
                logoUrl: body.logoUrl ?? null,
                attributesJson: body.attributes ?? {}
              })
              .returning()
        )
        if (!row) return status(422, { error: 'Could not create company' })
        return status(201, { company: mapCompany(row) })
      }
    )
    .post(
      '/:workspaceId/conversations',
      {
        params: paramsSchema,
        body: z.object({
          contactId: z.string().min(1),
          channel: z.string().trim().min(1).max(40).default('api_channel'),
          subject: z.string().trim().max(200).optional(),
          priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
          bodyMarkdown: z.string().trim().max(20_000).optional()
        })
      },
      async ({ params, body, request, status }) => {
        const auth = await requireScope(request, params.workspaceId, 'conversations:write')
        if (!auth) return status(401, { error: 'Invalid or insufficient API key' })
        const contactUuid = stripPublicPrefix(body.contactId)
        const entitlement = env
          ? await resolveWorkspaceEntitlement({
              dbClients,
              workspaceId: params.workspaceId,
              env
            })
          : null
        const created = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            const [contact] = await tx
              .select({ id: contacts.id })
              .from(contacts)
              .where(
                and(eq(contacts.workspaceId, params.workspaceId), eq(contacts.id, contactUuid))
              )
              .limit(1)
            if (!contact) return { kind: 'not_found' as const }

            if (entitlement) {
              const quota = await reserveConversationQuota({
                tx,
                entitlement,
                workspaceId: params.workspaceId
              })
              if (!quota.allowed) {
                return { kind: 'quota_blocked' as const, limit: quota.limit }
              }
            }

            const now = new Date()
            const conversationId = generateUuidV7()
            await tx.insert(conversations).values({
              id: conversationId,
              workspaceId: params.workspaceId,
              contactId: contact.id,
              channel: body.channel,
              status: 'open',
              priority: body.priority,
              subject: body.subject ?? body.bodyMarkdown?.slice(0, 80) ?? 'API conversation',
              lastEventAt: now,
              createdAt: now,
              updatedAt: now
            })

            if (body.bodyMarkdown) {
              const eventId = generateUuidV7()
              const seqNum = await allocateWorkspaceSeq({ tx, workspaceId: params.workspaceId })
              await tx.insert(timelineEvents).values({
                id: eventId,
                workspaceId: params.workspaceId,
                conversationId,
                seqNum,
                actorType: 'system',
                actorName: 'Subiza API',
                eventType: 'message',
                visibility: 'public',
                bodyMarkdown: body.bodyMarkdown,
                deliveryStatus: 'sent',
                channelMetaJson: { apiKeyId: auth.apiKeyId },
                createdAt: now
              })
              await tx
                .update(conversations)
                .set({
                  lastEventId: eventId,
                  lastEventPreview: body.bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 140),
                  updatedAt: now
                })
                .where(
                  and(
                    eq(conversations.workspaceId, params.workspaceId),
                    eq(conversations.id, conversationId)
                  )
                )
            }
            const summary = await loadConversationSummary({
              tx,
              workspaceId: params.workspaceId,
              conversationId
            })
            return { kind: 'created' as const, summary }
          }
        )
        if (created.kind === 'not_found') return status(404, { error: 'Contact not found' })
        if (created.kind === 'quota_blocked') {
          return status(422, {
            error:
              'Monthly conversation limit reached. Upgrade your plan to create more conversations.',
            code: 'quota_blocked',
            limit: created.limit
          })
        }
        if (!created.summary) return status(422, { error: 'Could not create conversation' })
        return status(201, { conversation: created.summary })
      }
    )

  // Keep this expansion opaque to the root app type to avoid quadratic Elysia type growth.
  return routes as unknown as Elysia
}
