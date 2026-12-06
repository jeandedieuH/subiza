import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { verifyWidgetToken } from '@subiza/auth'
import {
  and,
  attachments,
  auditLogs,
  contacts,
  conversations,
  csatRatings,
  type DbClients,
  desc,
  emailThreadRefs,
  eq,
  gdprRequests,
  inArray,
  mcpToolApprovals,
  mobileDevices,
  proactiveWidgetTriggers,
  sql,
  timelineEvents,
  whatsappMessages,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  csatRatingSchema,
  csatSubmitInputSchema,
  flexibleIdSchema,
  gdprRequestSchema,
  generateUuidV7,
  mobileDeviceRegisterInputSchema,
  proactiveEvaluationResponseSchema,
  proactiveTriggerSchema,
  toPublicId,
  upsertProactiveTriggerInputSchema,
  widgetContextSchema
} from '@subiza/shared'
import { Elysia } from 'elysia'
import { strToU8, zipSync } from 'fflate'
import { z } from 'zod'
import type { RealtimeHub } from '../../libs/realtime-hub'
import type { StorageDriver } from '../../libs/storage'
import type { createAuthPlugin } from '../../plugins/auth'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'

export const privacyJobNames = {
  retentionSweep: 'privacy.retention-sweep',
  gdprErasure: 'privacy.gdpr-erasure'
} as const

const errorModel = z.object({ error: z.string() })

function triggerDto(row: typeof proactiveWidgetTriggers.$inferSelect) {
  return {
    id: toPublicId('proactiveTrigger', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    enabled: row.enabled,
    priority: row.priority,
    rules: row.rulesJson as never,
    messageMarkdown: row.messageMarkdown,
    delaySeconds: row.delaySeconds,
    oncePerContact: row.oncePerContact,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

/** Server-side rule matcher keeps trigger logic out of the size-constrained widget bundle. */
export function evaluateProactiveRules({
  rules,
  context
}: {
  rules: Record<string, unknown>
  context: z.infer<typeof widgetContextSchema>
}) {
  const url = context.pageUrl ?? ''
  const includes = Array.isArray(rules.urlIncludes) ? rules.urlIncludes.map(String) : []
  const excludes = Array.isArray(rules.urlExcludes) ? rules.urlExcludes.map(String) : []
  const events = Array.isArray(rules.events) ? rules.events.map(String) : []
  const minTime = typeof rules.minTimeOnPageSeconds === 'number' ? rules.minTimeOnPageSeconds : 0
  if (includes.length && !includes.some((part) => url.includes(part))) return false
  if (excludes.some((part) => url.includes(part))) return false
  if (context.timeOnPageSeconds < minTime) return false
  if (events.length && !events.some((event) => context.events.includes(event))) return false
  const attrs = rules.attributeEquals
  if (attrs && typeof attrs === 'object') {
    for (const [key, expected] of Object.entries(attrs as Record<string, unknown>)) {
      if (!Object.hasOwn(context.attributes, key) || context.attributes[key] !== expected) {
        return false
      }
    }
  }
  return true
}

const CSAT_TOKEN_TTL_SECONDS = 14 * 24 * 60 * 60

function escapeCsatHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function makeCsatToken(
  secret: string,
  workspaceId: string,
  conversationId: string,
  contactId: string,
  expiresAtSec = Math.floor(Date.now() / 1000) + CSAT_TOKEN_TTL_SECONDS
) {
  const payload = `${workspaceId}.${conversationId}.${contactId}.${expiresAtSec}`
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`
}

function parseCsatToken(secret: string, token: string) {
  const parts = token.split('.')
  if (parts.length !== 5) return null
  const [workspaceId, conversationId, contactId, expiresRaw, signature] = parts
  if (!workspaceId || !conversationId || !contactId || !expiresRaw || !signature) return null
  const expiresAtSec = Number(expiresRaw)
  if (!Number.isInteger(expiresAtSec) || expiresAtSec < Math.floor(Date.now() / 1000)) {
    return null
  }
  const expectedPayload = `${workspaceId}.${conversationId}.${contactId}.${expiresRaw}`
  const expectedSig = createHmac('sha256', secret).update(expectedPayload).digest('base64url')
  const a = Buffer.from(signature, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return { workspaceId, conversationId, contactId }
}

export function buildCsatLink({
  appUrl,
  secret,
  workspaceId,
  conversationId,
  contactId
}: {
  appUrl: string
  secret: string
  workspaceId: string
  conversationId: string
  contactId: string
}) {
  const token = makeCsatToken(secret, workspaceId, conversationId, contactId)
  return `${appUrl.replace(/\/+$/, '')}/api/v1/csat?token=${encodeURIComponent(token)}`
}

async function saveCsat({
  dbClients,
  realtimeHub,
  secret,
  input
}: {
  dbClients: DbClients
  realtimeHub?: RealtimeHub | undefined
  secret: string
  input: z.infer<typeof csatSubmitInputSchema>
}) {
  if (!Number.isInteger(input.score) || input.score < 1 || input.score > 5) {
    return { ok: false as const, statusCode: 400 as const, error: 'Score must be between 1 and 5' }
  }
  const claims = parseCsatToken(secret, input.token)
  if (!claims)
    return { ok: false as const, statusCode: 401 as const, error: 'Invalid or expired CSAT token' }
  const result = await withWorkspace(
    { db: dbClients.appDb, workspaceId: claims.workspaceId },
    async (tx) => {
      const [conversation] = await tx
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, claims.workspaceId),
            eq(conversations.id, claims.conversationId)
          )
        )
        .limit(1)
      if (!conversation || conversation.contactId !== claims.contactId) return null
      const [row] = await tx
        .insert(csatRatings)
        .values({
          workspaceId: claims.workspaceId,
          conversationId: claims.conversationId,
          contactId: claims.contactId,
          score: input.score,
          comment: input.comment ?? null,
          channel: conversation.channel
        })
        .onConflictDoUpdate({
          target: [csatRatings.workspaceId, csatRatings.conversationId, csatRatings.contactId],
          set: { score: input.score, comment: input.comment ?? null, submittedAt: new Date() }
        })
        .returning()
      if (!row) return null
      const eventId = generateUuidV7()
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId: claims.workspaceId })
      const now = new Date()
      const [event] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId: claims.workspaceId,
          conversationId: claims.conversationId,
          seqNum,
          actorType: 'contact',
          actorId: claims.contactId,
          eventType: 'csat_submitted',
          visibility: 'internal',
          bodyMarkdown: `CSAT ${input.score}/5${input.comment ? `: ${input.comment}` : ''}`,
          channelMetaJson: { score: input.score, channel: conversation.channel },
          createdAt: now
        })
        .returning()
      await tx
        .update(conversations)
        .set({ lastEventId: eventId, lastEventAt: now, updatedAt: now })
        .where(
          and(
            eq(conversations.workspaceId, claims.workspaceId),
            eq(conversations.id, claims.conversationId)
          )
        )
      const summary = await loadConversationSummary({
        tx,
        workspaceId: claims.workspaceId,
        conversationId: claims.conversationId
      })
      return { row, event, summary }
    }
  )
  if (!result)
    return { ok: false as const, statusCode: 404 as const, error: 'Conversation not found' }
  if (realtimeHub && result.event) {
    await realtimeHub.publishTimelineEvent({
      workspaceId: claims.workspaceId,
      event: mapTimelineEventRow(result.event)
    })
    if (result.summary) {
      await realtimeHub.publishConversationUpdated({
        workspaceId: claims.workspaceId,
        conversation: result.summary
      })
    }
  }
  return {
    ok: true as const,
    data: {
      rating: {
        id: toPublicId('csatRating', result.row.id),
        conversationId: toPublicId('conversation', result.row.conversationId),
        score: result.row.score,
        comment: result.row.comment,
        channel: result.row.channel,
        submittedAt: result.row.submittedAt.toISOString()
      }
    }
  }
}

function publicExportPayload(data: NonNullable<Awaited<ReturnType<typeof exportContact>>>) {
  return {
    ...data,
    attachments: data.attachments.map(({ storageKey: _storageKey, ...attachment }) => attachment)
  }
}

function signExportPayload(data: unknown, secret: string) {
  const canonicalJson = JSON.stringify(data)
  return {
    ...(data as Record<string, unknown>),
    integrity: {
      algorithm: 'HMAC-SHA256',
      signature: createHmac('sha256', secret).update(canonicalJson).digest('base64url'),
      signedPayloadJson: canonicalJson
    }
  }
}

async function buildExportArchive({
  dbClients,
  storageDriver,
  workspaceId,
  contactId,
  secret
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  workspaceId: string
  contactId: string
  secret: string
}) {
  const data = await exportContact({ dbClients, workspaceId, contactId })
  if (!data) return null
  const signed = signExportPayload(publicExportPayload(data), secret)
  const files: Record<string, Uint8Array> = {
    'export.json': strToU8(JSON.stringify(signed, null, 2))
  }
  for (const attachment of data.attachments) {
    const object = await storageDriver.getObject(attachment.storageKey).catch(() => null)
    if (!object) continue
    const safeName = attachment.filename.replace(/[^a-zA-Z0-9._-]+/g, '-')
    files[`attachments/${attachment.id}-${safeName}`] = object.bytes
  }
  return {
    bytes: zipSync(files),
    filename: `subiza-gdpr-export-${contactId}.zip`,
    attachmentCount: Object.keys(files).length - 1
  }
}

async function exportContact({
  dbClients,
  workspaceId,
  contactId
}: {
  dbClients: DbClients
  workspaceId: string
  contactId: string
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)
    if (!contact) return null
    const convos = await tx
      .select()
      .from(conversations)
      .where(
        and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, contactId))
      )
    const convoIds = convos.map((conversation) => conversation.id)
    const events = convoIds.length
      ? await tx
          .select()
          .from(timelineEvents)
          .where(
            and(
              eq(timelineEvents.workspaceId, workspaceId),
              inArray(timelineEvents.conversationId, convoIds),
              eq(timelineEvents.visibility, 'public')
            )
          )
      : []
    return {
      exportedAt: new Date().toISOString(),
      contact,
      conversations: convos,
      timelineEvents: events,
      attachments: convoIds.length
        ? await tx
            .select({
              id: attachments.id,
              conversationId: attachments.conversationId,
              timelineEventId: attachments.timelineEventId,
              storageKey: attachments.storageKey,
              filename: attachments.filename,
              mimeType: attachments.mimeType,
              sizeBytes: attachments.sizeBytes,
              createdAt: attachments.createdAt
            })
            .from(attachments)
            .where(
              and(
                eq(attachments.workspaceId, workspaceId),
                inArray(attachments.conversationId, convoIds)
              )
            )
        : [],
      csatRatings: await tx
        .select()
        .from(csatRatings)
        .where(and(eq(csatRatings.workspaceId, workspaceId), eq(csatRatings.contactId, contactId)))
    }
  })
}

/** Irreversibly pseudonymizes contact PII. Random per-erasure key material is never persisted. */
export async function cryptographicallyEraseContact({
  dbClients,
  storageDriver,
  workspaceId,
  contactId
}: {
  dbClients: DbClients
  storageDriver?: StorageDriver | undefined
  workspaceId: string
  contactId: string
}) {
  const shreddingKey = randomBytes(32)
  const pseudonym = createHmac('sha256', shreddingKey)
    .update(`${workspaceId}:${contactId}`)
    .digest('hex')
    .slice(0, 24)
  shreddingKey.fill(0)
  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    const convos = await tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, contactId))
      )
    await tx
      .update(contacts)
      .set({
        name: `Erased contact ${pseudonym}`,
        primaryEmail: null,
        phone: null,
        attributesJson: { gdprErased: true, pseudonym },
        anonymizedAt: now,
        updatedAt: now
      })
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
    await tx.execute(
      sql`delete from contact_identities where workspace_id=${workspaceId} and contact_id=${contactId}`
    )
    await tx.execute(
      sql`delete from mobile_devices where workspace_id=${workspaceId} and contact_id=${contactId}`
    )
    const attachmentKeys: string[] = []
    const unlinkedAttachments = await tx
      .select({ id: attachments.id, storageKey: attachments.storageKey })
      .from(attachments)
      .where(
        and(
          eq(attachments.workspaceId, workspaceId),
          eq(attachments.uploadedByType, 'contact'),
          eq(attachments.uploadedById, contactId)
        )
      )
    for (const row of unlinkedAttachments) {
      attachmentKeys.push(row.storageKey)
      await tx.delete(attachments).where(eq(attachments.id, row.id))
    }
    for (const conversation of convos) {
      const rows = await tx
        .select({ id: attachments.id, storageKey: attachments.storageKey })
        .from(attachments)
        .where(
          and(
            eq(attachments.workspaceId, workspaceId),
            eq(attachments.conversationId, conversation.id)
          )
        )
      attachmentKeys.push(...rows.map((row) => row.storageKey))
      for (const row of rows) await tx.delete(attachments).where(eq(attachments.id, row.id))
      // Erasure covers the whole conversation transcript because even agent-authored replies can
      // quote or repeat customer PII. Aggregate rollup rows contain no contact identifiers.
      await tx.execute(
        sql`update timeline_events set body_markdown='[erased]', body_html_sanitized=null, attachments_json='[]'::jsonb, channel_meta_json='{}'::jsonb, actor_name=null where workspace_id=${workspaceId} and conversation_id=${conversation.id}`
      )
      await tx.execute(
        sql`update conversations set subject='Erased conversation', last_event_preview='[erased]', metadata_json='{}'::jsonb, tags_text='{}'::text[], updated_at=now() where workspace_id=${workspaceId} and id=${conversation.id}`
      )
      await tx
        .update(whatsappMessages)
        .set({ mediaId: null, updatedAt: now })
        .where(
          and(
            eq(whatsappMessages.workspaceId, workspaceId),
            eq(whatsappMessages.conversationId, conversation.id)
          )
        )
      await tx
        .update(emailThreadRefs)
        .set({ subjectNormalized: '[erased]' })
        .where(
          and(
            eq(emailThreadRefs.workspaceId, workspaceId),
            eq(emailThreadRefs.conversationId, conversation.id)
          )
        )
      await tx
        .update(mcpToolApprovals)
        .set({
          argumentsJson: {},
          approvedArgumentsJson: null,
          resultJson: null,
          error: null,
          updatedAt: now
        })
        .where(
          and(
            eq(mcpToolApprovals.workspaceId, workspaceId),
            eq(mcpToolApprovals.conversationId, conversation.id)
          )
        )
    }
    await tx.execute(
      sql`update csat_ratings set comment=null where workspace_id=${workspaceId} and contact_id=${contactId}`
    )
    return { erasedConversations: convos.length, pseudonym, attachmentKeys }
  })
  if (storageDriver) {
    for (const key of result.attachmentKeys) {
      await storageDriver.deleteObject(key).catch(() => undefined)
    }
  }
  return { erasedConversations: result.erasedConversations, pseudonym: result.pseudonym }
}

export async function sweepRetention({
  dbClients,
  storageDriver
}: {
  dbClients: DbClients
  storageDriver?: StorageDriver | undefined
}) {
  const workspaces = await dbClients.adminDb.query.workspaces.findMany()
  let deletedConversations = 0
  for (const workspace of workspaces) {
    const attachmentKeys: string[] = []
    const deleted = await withWorkspace(
      { db: dbClients.appDb, workspaceId: workspace.id },
      async (tx) => {
        const keys = await tx.execute(sql`
        select a.storage_key from attachments a
        join conversations c on c.id=a.conversation_id
        where a.workspace_id=${workspace.id} and c.workspace_id=${workspace.id}
          and c.resolved_at is not null
          and c.resolved_at < now() - (${workspace.retentionDays} || ' days')::interval
      `)
        attachmentKeys.push(
          ...keys.rows
            .map((row) => String((row as { storage_key?: string }).storage_key ?? ''))
            .filter(Boolean)
        )
        // Attachment rows intentionally use SET NULL conversation references so inbound lifecycle
        // operations do not lose files accidentally; retention therefore deletes their metadata first.
        await tx.execute(sql`
        delete from attachments a using conversations c
        where a.conversation_id=c.id and a.workspace_id=${workspace.id} and c.workspace_id=${workspace.id}
          and c.resolved_at is not null
          and c.resolved_at < now() - (${workspace.retentionDays} || ' days')::interval
      `)
        // Deleting the expired closed conversation cascades tenant-owned timeline events, CSAT rows,
        // and channel refs in one RLS-checked transaction.
        const result = await tx.execute(sql`
        delete from conversations
        where workspace_id=${workspace.id} and resolved_at is not null
          and resolved_at < now() - (${workspace.retentionDays} || ' days')::interval
      `)
        return Number((result as { rowCount?: number }).rowCount ?? 0)
      }
    )
    deletedConversations += deleted
    if (storageDriver) {
      for (const key of attachmentKeys) await storageDriver.deleteObject(key).catch(() => undefined)
    }
  }
  return { deletedConversations, workspaces: workspaces.length }
}

/** Sends Expo push notifications for public agent replies. Token registration is tenant-scoped;
 * Expo transport failures are deliberately non-blocking for the canonical conversation flow. */
export async function sendMobilePushNotifications({
  dbClients,
  workspaceId,
  conversationId,
  bodyMarkdown,
  fetcher = fetch
}: {
  dbClients: DbClients
  workspaceId: string
  conversationId: string
  bodyMarkdown: string
  fetcher?: typeof fetch
}) {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conversation] = await tx
      .select({ contactId: conversations.contactId })
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conversation) return []
    return tx
      .select()
      .from(mobileDevices)
      .where(
        and(
          eq(mobileDevices.workspaceId, workspaceId),
          eq(mobileDevices.contactId, conversation.contactId)
        )
      )
  })
  const messages = rows
    .filter((row) => row.pushToken.startsWith('ExponentPushToken'))
    .map((row) => ({
      to: row.pushToken,
      title: 'New support reply',
      body: bodyMarkdown.replace(/\s+/g, ' ').slice(0, 160),
      data: { conversationId }
    }))
  if (!messages.length) return { sent: 0 }
  const response = await fetcher('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(messages)
  })
  if (!response.ok) throw new Error(`Expo push failed (${response.status})`)
  return { sent: messages.length }
}

export function createEngagementModule({
  dbClients,
  authPlugin,
  storageDriver,
  realtimeHub,
  env
}: {
  dbClients: DbClients
  authPlugin: ReturnType<typeof createAuthPlugin>
  storageDriver: StorageDriver
  realtimeHub?: RealtimeHub | undefined
  env: AppEnv
}) {
  const admin = new Elysia({
    name: 'module:engagement-admin',
    prefix: '/api/v1/workspaces/:workspaceId'
  })
    .use(authPlugin)
    .guard({ requireAuth: true, params: z.object({ workspaceId: flexibleIdSchema('workspace') }) })
    .get(
      '/proactive-triggers',
      {
        response: {
          200: z.object({ triggers: z.array(proactiveTriggerSchema) }),
          401: errorModel,
          403: errorModel
        }
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .select()
              .from(proactiveWidgetTriggers)
              .where(eq(proactiveWidgetTriggers.workspaceId, params.workspaceId))
              .orderBy(proactiveWidgetTriggers.priority)
        )
        return { triggers: rows.map(triggerDto) }
      }
    )
    .post(
      '/proactive-triggers',
      {
        body: upsertProactiveTriggerInputSchema,
        response: {
          201: z.object({ trigger: proactiveTriggerSchema }),
          401: errorModel,
          403: errorModel
        }
      },
      async ({ params, body, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const [row] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .insert(proactiveWidgetTriggers)
              .values({
                workspaceId: params.workspaceId,
                name: body.name,
                enabled: body.enabled,
                priority: body.priority,
                rulesJson: body.rules,
                messageMarkdown: body.messageMarkdown,
                delaySeconds: body.delaySeconds,
                oncePerContact: body.oncePerContact
              })
              .returning()
        )
        if (!row) throw new Error('Failed to create trigger')
        return status(201, { trigger: triggerDto(row) })
      }
    )
    .patch(
      '/proactive-triggers/:triggerId',
      {
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          triggerId: flexibleIdSchema('proactiveTrigger')
        }),
        body: upsertProactiveTriggerInputSchema,
        response: {
          200: z.object({ trigger: proactiveTriggerSchema }),
          401: errorModel,
          403: errorModel,
          404: errorModel
        }
      },
      async ({ params, body, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const [row] = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .update(proactiveWidgetTriggers)
              .set({
                name: body.name,
                enabled: body.enabled,
                priority: body.priority,
                rulesJson: body.rules,
                messageMarkdown: body.messageMarkdown,
                delaySeconds: body.delaySeconds,
                oncePerContact: body.oncePerContact,
                updatedAt: new Date()
              })
              .where(
                and(
                  eq(proactiveWidgetTriggers.workspaceId, params.workspaceId),
                  eq(proactiveWidgetTriggers.id, params.triggerId)
                )
              )
              .returning()
        )
        if (!row) return status(404, { error: 'Trigger not found' })
        return { trigger: triggerDto(row) }
      }
    )
    .delete(
      '/proactive-triggers/:triggerId',
      {
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          triggerId: flexibleIdSchema('proactiveTrigger')
        }),
        response: {
          200: z.object({ ok: z.boolean() }),
          401: errorModel,
          403: errorModel,
          404: errorModel
        }
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .delete(proactiveWidgetTriggers)
              .where(
                and(
                  eq(proactiveWidgetTriggers.workspaceId, params.workspaceId),
                  eq(proactiveWidgetTriggers.id, params.triggerId)
                )
              )
              .returning({ id: proactiveWidgetTriggers.id })
        )
        if (rows.length === 0) return status(404, { error: 'Trigger not found' })
        return { ok: true }
      }
    )
    .post(
      '/contacts/:contactId/gdpr/export',
      {
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          contactId: flexibleIdSchema('contact')
        }),
        response: {
          200: z.object({ export: z.unknown() }),
          401: errorModel,
          403: errorModel,
          404: errorModel
        }
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const data = await exportContact({
          dbClients,
          workspaceId: params.workspaceId,
          contactId: params.contactId
        })
        if (!data) return status(404, { error: 'Contact not found' })
        await withWorkspace({ db: dbClients.appDb, workspaceId: params.workspaceId }, async (tx) =>
          tx.insert(gdprRequests).values({
            workspaceId: params.workspaceId,
            contactId: params.contactId,
            requestType: 'export',
            status: 'completed',
            requestedByUserId: user.id,
            payloadJson: { exportedAt: data.exportedAt },
            completedAt: new Date()
          })
        )
        // Sign the exact public export payload so recipients can detect post-download tampering.
        return { export: signExportPayload(publicExportPayload(data), env.BETTER_AUTH_SECRET) }
      }
    )
    .post(
      '/contacts/:contactId/gdpr/export/archive',
      {
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          contactId: flexibleIdSchema('contact')
        })
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const archive = await buildExportArchive({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          contactId: params.contactId,
          secret: env.BETTER_AUTH_SECRET
        })
        if (!archive) return status(404, { error: 'Contact not found' })
        await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) => {
            await tx.insert(gdprRequests).values({
              workspaceId: params.workspaceId,
              contactId: params.contactId,
              requestType: 'export',
              status: 'completed',
              requestedByUserId: user.id,
              payloadJson: { format: 'zip', attachmentCount: archive.attachmentCount },
              completedAt: new Date()
            })
            await tx.insert(auditLogs).values({
              workspaceId: params.workspaceId,
              actorUserId: user.id,
              action: 'gdpr.export.archive',
              targetType: 'contact',
              targetId: params.contactId,
              metadataJson: { attachmentCount: archive.attachmentCount }
            })
          }
        )
        const body = archive.bytes.buffer.slice(
          archive.bytes.byteOffset,
          archive.bytes.byteOffset + archive.bytes.byteLength
        ) as ArrayBuffer
        return new Response(body, {
          headers: {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="${archive.filename}"`,
            'x-subiza-attachment-count': String(archive.attachmentCount)
          }
        })
      }
    )
    .post(
      '/contacts/:contactId/gdpr/erasure',
      {
        params: z.object({
          workspaceId: flexibleIdSchema('workspace'),
          contactId: flexibleIdSchema('contact')
        }),
        response: {
          200: z.object({
            erasure: z.object({ erasedConversations: z.number(), pseudonym: z.string() })
          }),
          401: errorModel,
          403: errorModel
        }
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const result = await cryptographicallyEraseContact({
          dbClients,
          storageDriver,
          workspaceId: params.workspaceId,
          contactId: params.contactId
        })
        await withWorkspace({ db: dbClients.appDb, workspaceId: params.workspaceId }, async (tx) =>
          tx.insert(gdprRequests).values({
            workspaceId: params.workspaceId,
            contactId: params.contactId,
            requestType: 'erasure',
            status: 'completed',
            requestedByUserId: user.id,
            payloadJson: result,
            completedAt: new Date()
          })
        )
        return { erasure: result }
      }
    )
    .get(
      '/gdpr/requests',
      {
        response: {
          200: z.object({ requests: z.array(gdprRequestSchema) }),
          401: errorModel,
          403: errorModel
        }
      },
      async ({ params, user, status }) => {
        if (
          !(await requireWorkspaceAccess({
            db: dbClients.appDb,
            workspaceId: params.workspaceId,
            userId: user.id,
            requiredRole: 'admin'
          }))
        )
          return status(403, { error: 'Admin role required' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: params.workspaceId },
          async (tx) =>
            tx
              .select()
              .from(gdprRequests)
              .where(eq(gdprRequests.workspaceId, params.workspaceId))
              .orderBy(desc(gdprRequests.createdAt))
        )
        return {
          requests: rows.map((row) => ({
            id: toPublicId('gdprRequest', row.id),
            contactId: toPublicId('contact', row.contactId),
            requestType: row.requestType as 'export' | 'erasure',
            status: row.status,
            error: row.error,
            createdAt: row.createdAt.toISOString(),
            completedAt: row.completedAt?.toISOString() ?? null
          }))
        }
      }
    )

  const publicRoutes = new Elysia({ name: 'module:engagement-public' })
    .post(
      '/api/v1/csat',
      {
        body: csatSubmitInputSchema,
        response: {
          201: z.object({ rating: csatRatingSchema }),
          400: errorModel,
          401: errorModel,
          404: errorModel
        }
      },
      async ({ body, status }) => {
        const result = await saveCsat({
          dbClients,
          realtimeHub,
          secret: env.BETTER_AUTH_SECRET,
          input: body
        })
        if (!result.ok) return status(result.statusCode, { error: result.error })
        return status(201, result.data)
      }
    )
    .get(
      '/api/v1/csat',
      { query: z.object({ token: z.string().optional(), score: z.string().optional() }) },
      async ({ query }) => {
        if (!query.token) return new Response('Invalid CSAT link', { status: 400 })
        if (!parseCsatToken(env.BETTER_AUTH_SECRET, query.token)) {
          return new Response('Invalid or expired CSAT link', { status: 401 })
        }
        const escapedToken = escapeCsatHtml(query.token)
        const forms = [1, 2, 3, 4, 5]
          .map(
            (score) =>
              `<form method="post" action="/api/v1/csat/submit" style="display:inline-block;margin:.4rem"><input type="hidden" name="token" value="${escapedToken}" /><input type="hidden" name="score" value="${score}" /><button type="submit" style="padding:.8rem 1rem;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer;font-size:1rem">${score}</button></form>`
          )
          .join('')
        return new Response(
          `<!doctype html><title>Rate support</title><main style="font-family:system-ui;max-width:32rem;margin:4rem auto;text-align:center"><h1>How was your support experience?</h1><p>1 is poor, 5 is excellent.</p>${forms}</main>`,
          { headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      }
    )
    .post('/api/v1/csat/submit', { parse: 'none' }, async ({ request }) => {
      const form = await request.formData().catch(() => null)
      const token = typeof form?.get('token') === 'string' ? String(form.get('token')) : ''
      const score = Number(form?.get('score'))
      const commentRaw = form?.get('comment')
      const comment =
        typeof commentRaw === 'string' && commentRaw.trim() ? commentRaw.trim() : undefined
      const result = await saveCsat({
        dbClients,
        realtimeHub,
        secret: env.BETTER_AUTH_SECRET,
        input: { token, score, ...(comment ? { comment } : {}) }
      })
      if (!result.ok) {
        return new Response(escapeCsatHtml(result.error), {
          status: result.statusCode,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        })
      }
      return new Response(
        '<!doctype html><title>Thank you</title><main style="font-family:system-ui;max-width:32rem;margin:4rem auto;text-align:center"><h1>Thank you</h1><p>Your feedback has been recorded.</p></main>',
        { headers: { 'content-type': 'text/html; charset=utf-8' } }
      )
    })
    .post(
      '/api/v1/widget/proactive/evaluate',
      {
        body: widgetContextSchema,
        response: { 200: proactiveEvaluationResponseSchema, 401: errorModel }
      },
      async ({ request, body, status }) => {
        const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid widget token' })
        const rows = await withWorkspace(
          { db: dbClients.appDb, workspaceId: claims.workspaceId },
          async (tx) =>
            tx
              .select()
              .from(proactiveWidgetTriggers)
              .where(
                and(
                  eq(proactiveWidgetTriggers.workspaceId, claims.workspaceId),
                  eq(proactiveWidgetTriggers.enabled, true)
                )
              )
              .orderBy(proactiveWidgetTriggers.priority)
        )
        const match = rows.find((row) =>
          evaluateProactiveRules({ rules: row.rulesJson, context: body })
        )
        return {
          trigger: match
            ? {
                id: toPublicId('proactiveTrigger', match.id),
                messageMarkdown: match.messageMarkdown,
                delaySeconds: match.delaySeconds,
                oncePerContact: match.oncePerContact
              }
            : null
        }
      }
    )
    .post(
      '/api/v1/widget/mobile/devices',
      {
        body: mobileDeviceRegisterInputSchema,
        response: { 201: z.object({ registered: z.boolean() }), 401: errorModel }
      },
      async ({ request, body, status }) => {
        const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
        const claims = token ? verifyWidgetToken({ secret: env.BETTER_AUTH_SECRET, token }) : null
        if (!claims) return status(401, { error: 'Invalid widget token' })
        const now = new Date()
        await withWorkspace({ db: dbClients.appDb, workspaceId: claims.workspaceId }, async (tx) =>
          tx
            .insert(mobileDevices)
            .values({
              workspaceId: claims.workspaceId,
              contactId: claims.contactId,
              platform: body.platform,
              pushToken: body.pushToken,
              appVersion: body.appVersion ?? null,
              locale: body.locale ?? null,
              timezone: body.timezone ?? null,
              lastSeenAt: now,
              updatedAt: now
            })
            .onConflictDoUpdate({
              target: [mobileDevices.workspaceId, mobileDevices.platform, mobileDevices.pushToken],
              set: {
                contactId: claims.contactId,
                appVersion: body.appVersion ?? null,
                locale: body.locale ?? null,
                timezone: body.timezone ?? null,
                lastSeenAt: now,
                updatedAt: now
              }
            })
        )
        return status(201, { registered: true })
      }
    )

  return new Elysia({ name: 'module:engagement' }).use(admin).use(publicRoutes)
}
