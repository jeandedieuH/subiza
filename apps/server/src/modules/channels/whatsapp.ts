import { createHmac } from 'node:crypto'
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  type KeyRingConfig
} from '@subiza/auth'
import {
  createWhatsAppCloudClient,
  getCustomerServiceWindowState,
  type NormalizedInboundWhatsAppMessage,
  type WhatsAppCloudConfig
} from '@subiza/channels'
import {
  and,
  attachments,
  channelConnections,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  timelineEvents,
  whatsappMessages,
  whatsappTemplates,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  generateUuidV7,
  toPublicId,
  type WhatsappConnectionSummaryDto,
  type WhatsappTemplateDto
} from '@subiza/shared'
import {
  featureError,
  reserveConversationQuota,
  resolveWorkspaceEntitlement,
  workspaceHasFeature
} from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { type StorageDriver, validateAttachmentUpload } from '../../libs/storage'
import { maybeEmitOutOfOfficeReply } from '../automation/inbox-operations-service'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'

function decryptConfig(row: typeof channelConnections.$inferSelect, keyConfig: KeyRingConfig) {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as WhatsAppCloudConfig
}

function webhookUrl(env: AppEnv, workspaceId: string) {
  return `${env.APP_URL.replace(/\/+$/, '')}/api/v1/webhooks/whatsapp/${toPublicId('workspace', workspaceId)}`
}

function summary(
  row: typeof channelConnections.$inferSelect,
  config: WhatsAppCloudConfig,
  env: AppEnv
): WhatsappConnectionSummaryDto {
  return {
    id: toPublicId('channelConnection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: 'whatsapp',
    name: row.name,
    status: row.status,
    phoneNumberId: config.phoneNumberId,
    businessAccountId: config.businessAccountId,
    webhookUrl: webhookUrl(env, row.workspaceId),
    webhookVerifyTokenPreview: `${config.webhookVerifyToken.slice(0, 4)}…`,
    defaultTemplateName: config.defaultTemplateName ?? null,
    lastHealthCheckAt: row.lastHealthCheckAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listWhatsappConnections({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: AppEnv
  workspaceId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.provider, 'whatsapp')
        )
      )
      .orderBy(desc(channelConnections.createdAt))
  )
  return {
    ok: true as const,
    data: { connections: rows.map((row) => summary(row, decryptConfig(row, keyConfig), env)) }
  }
}

export async function createWhatsappConnection({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  name,
  config
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: AppEnv
  workspaceId: string
  userId: string
  name: string
  config: WhatsAppCloudConfig
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whatsapp' }))) {
    return { ok: false as const, statusCode: 403 as const, error: featureError('whatsapp') }
  }
  if (!config.appSecret?.trim() || !config.webhookVerifyToken?.trim()) {
    return {
      ok: false as const,
      statusCode: 422 as const,
      error: 'WhatsApp appSecret and webhookVerifyToken are required'
    }
  }
  try {
    await assertSafeOutboundUrl({
      url: config.apiBaseUrl,
      allowlist: env.SUBIZA_SSRF_ALLOWLIST
    })
  } catch (error) {
    return {
      ok: false as const,
      statusCode: 422 as const,
      error: error instanceof Error ? error.message : 'Invalid WhatsApp API base URL'
    }
  }
  const encrypted = encryptSecret({ plaintext: JSON.stringify(config), workspaceId, keyConfig })
  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .insert(channelConnections)
      .values({
        workspaceId,
        provider: 'whatsapp',
        name,
        configEncrypted: encrypted,
        status: 'active'
      })
      .returning()
  )
  if (!row) throw new Error('Failed to create WhatsApp connection')
  return { ok: true as const, data: { connection: summary(row, config, env) } }
}

export async function findWhatsappWebhookConfigs({
  dbClients,
  keyConfig,
  workspaceId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
}) {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.provider, 'whatsapp'),
          eq(channelConnections.status, 'active')
        )
      )
  )
  return rows.map((row) => ({ row, config: decryptConfig(row, keyConfig) }))
}

export async function syncWhatsappTemplates({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  connectionId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env?: AppEnv | undefined
  workspaceId: string
  connectionId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels',
    env
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  if (env && !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whatsapp' }))) {
    return { ok: false as const, statusCode: 403 as const, error: featureError('whatsapp') }
  }
  const [connection] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId)
        )
      )
      .limit(1)
  )
  if (!connection)
    return { ok: false as const, statusCode: 404 as const, error: 'WhatsApp connection not found' }
  const config = decryptConfig(connection, keyConfig)
  const remoteTemplates = await createWhatsAppCloudClient({
    config,
    ...(env?.SUBIZA_SSRF_ALLOWLIST ? { allowlist: env.SUBIZA_SSRF_ALLOWLIST } : {})
  }).listTemplates()
  const now = new Date()
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    for (const template of remoteTemplates) {
      await tx
        .insert(whatsappTemplates)
        .values({
          workspaceId,
          connectionId,
          name: template.name,
          language: template.language,
          category: template.category,
          status: template.status,
          bodyText: template.bodyText,
          componentsJson: template.components,
          variablesText: template.variables,
          lastSyncedAt: now,
          updatedAt: now
        })
        .onConflictDoUpdate({
          target: [
            whatsappTemplates.workspaceId,
            whatsappTemplates.connectionId,
            whatsappTemplates.name,
            whatsappTemplates.language
          ],
          set: {
            category: template.category,
            status: template.status,
            bodyText: template.bodyText,
            componentsJson: template.components,
            variablesText: template.variables,
            lastSyncedAt: now,
            updatedAt: now
          }
        })
    }
  })
  return { ok: true as const, data: { synced: remoteTemplates.length } }
}

export async function listWhatsappTemplates({
  dbClients,
  workspaceId,
  connectionId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  connectionId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(whatsappTemplates)
      .where(
        and(
          eq(whatsappTemplates.workspaceId, workspaceId),
          eq(whatsappTemplates.connectionId, connectionId)
        )
      )
      .orderBy(whatsappTemplates.name)
  )
  const templates: WhatsappTemplateDto[] = rows.map((row) => ({
    id: toPublicId('whatsappTemplate', row.id),
    connectionId: toPublicId('channelConnection', row.connectionId),
    name: row.name,
    language: row.language,
    category: row.category,
    status: row.status,
    bodyText: row.bodyText,
    variables: row.variablesText,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null
  }))
  return { ok: true as const, data: { templates } }
}

export async function ingestInboundWhatsappMessage({
  dbClients,
  realtimeHub,
  storageDriver,
  env,
  workspaceId,
  connectionId,
  client,
  message,
  logger
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  storageDriver: StorageDriver
  env: AppEnv
  workspaceId: string
  connectionId: string
  client: ReturnType<typeof createWhatsAppCloudClient>
  message: NormalizedInboundWhatsAppMessage
  logger?: AppLogger | undefined
}) {
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  if (entitlement.planTier !== 'oss' && !entitlement.isPlatformAdminExempt) {
    if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whatsapp' }))) {
      logger?.info({ workspaceId }, 'Inbound WhatsApp skipped: whatsapp not included in plan')
      return { deduplicated: true, conversationId: null }
    }
  }

  // Pre-check deduplication before performing external media download or object-store writes.
  const preExisting = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ conversationId: whatsappMessages.conversationId })
      .from(whatsappMessages)
      .where(
        and(
          eq(whatsappMessages.workspaceId, workspaceId),
          eq(whatsappMessages.connectionId, connectionId),
          eq(whatsappMessages.waMessageId, message.waMessageId)
        )
      )
      .limit(1)
    return row ?? null
  })
  if (preExisting) {
    return {
      deduplicated: true as const,
      conversationId: preExisting.conversationId
        ? toPublicId('conversation', preExisting.conversationId)
        : null
    }
  }

  let stagedMedia: {
    attachmentId: string
    storageKey: string
    safeFilename: string
    mimeType: string
    sizeBytes: number
  } | null = null
  if (message.media) {
    try {
      const media = await client.downloadMedia(message.media.id)
      const validated = validateAttachmentUpload({
        filename: message.media.filename ?? media.filename,
        mimeType: message.media.mimeType ?? media.mimeType,
        bytes: media.bytes,
        maxBytes: env.UPLOAD_MAX_BYTES
      })
      const attachmentId = generateUuidV7()
      const storageKey = `${workspaceId}/${attachmentId}-${validated.safeFilename}`
      await storageDriver.putObject({
        key: storageKey,
        bytes: media.bytes,
        contentType: validated.mimeType
      })
      stagedMedia = {
        attachmentId,
        storageKey,
        safeFilename: validated.safeFilename,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes
      }
    } catch (error) {
      logger?.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'WhatsApp media sync skipped'
      )
    }
  }

  let result:
    | { deduplicated: true; conversationId: string | null }
    | { blocked: true }
    | {
        deduplicated: false
        createdConversation: boolean
        event: typeof timelineEvents.$inferSelect | undefined
        summary: Awaited<ReturnType<typeof loadConversationSummary>>
        conversationId: string
      }
  try {
    result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const [existing] = await tx
        .select({ conversationId: whatsappMessages.conversationId })
        .from(whatsappMessages)
        .where(
          and(
            eq(whatsappMessages.workspaceId, workspaceId),
            eq(whatsappMessages.connectionId, connectionId),
            eq(whatsappMessages.waMessageId, message.waMessageId)
          )
        )
        .limit(1)
      if (existing) return { deduplicated: true as const, conversationId: existing.conversationId }

      const now = new Date()
      const phone = message.from.replace(/[^0-9+]/g, '')
      const [identity] = await tx
        .select({ contactId: contactIdentities.contactId })
        .from(contactIdentities)
        .where(
          and(
            eq(contactIdentities.workspaceId, workspaceId),
            eq(contactIdentities.provider, 'whatsapp'),
            eq(contactIdentities.identifier, phone)
          )
        )
        .limit(1)
      let contactId = identity?.contactId
      if (!contactId) {
        contactId = generateUuidV7()
        await tx.insert(contacts).values({
          id: contactId,
          workspaceId,
          name: phone,
          phone,
          firstSeenAt: now,
          lastSeenAt: now
        })
        await tx.insert(contactIdentities).values({
          workspaceId,
          contactId,
          provider: 'whatsapp',
          identifier: phone,
          verifiedAt: now
        })
      } else {
        await tx
          .update(contacts)
          .set({ phone, lastSeenAt: now, updatedAt: now })
          .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      }

      // Spam-block enforcement: messages from blocked contacts are dropped silently before
      // any conversation or timeline event is created.
      const [waBlockRow] = await tx
        .select({ blockedAt: contacts.blockedAt })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
        .limit(1)
      if (waBlockRow?.blockedAt) {
        return { blocked: true as const }
      }

      const [existingConversation] = await tx
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.contactId, contactId),
            eq(conversations.channel, 'whatsapp')
          )
        )
        .orderBy(desc(conversations.lastEventAt))
        .limit(1)
      const createdConversation =
        !existingConversation || existingConversation.status === 'resolved'
      const conversationId = createdConversation ? generateUuidV7() : existingConversation.id
      let conversationIsOverQuota = existingConversation?.status === 'over_quota'
      if (createdConversation) {
        const quota = await reserveConversationQuota({ tx, entitlement, workspaceId, now })
        conversationIsOverQuota = !quota.allowed
        await tx.insert(conversations).values({
          id: conversationId,
          workspaceId,
          contactId,
          channel: 'whatsapp',
          status: quota.allowed ? 'open' : 'over_quota',
          subject: `WhatsApp ${phone}`,
          createdAt: now,
          updatedAt: now
        })
      }

      const eventId = generateUuidV7()
      const storedAttachments = []
      const pendingAttachmentRows: Array<typeof attachments.$inferInsert> = []
      if (stagedMedia) {
        pendingAttachmentRows.push({
          id: stagedMedia.attachmentId,
          workspaceId,
          conversationId,
          timelineEventId: eventId,
          storageKey: stagedMedia.storageKey,
          filename: stagedMedia.safeFilename,
          mimeType: stagedMedia.mimeType,
          sizeBytes: stagedMedia.sizeBytes,
          uploadedByType: 'contact',
          uploadedById: contactId
        })
        const publicId = toPublicId('attachment', stagedMedia.attachmentId)
        storedAttachments.push({
          id: publicId,
          filename: stagedMedia.safeFilename,
          mimeType: stagedMedia.mimeType,
          sizeBytes: stagedMedia.sizeBytes,
          url: `/api/v1/workspaces/${toPublicId('workspace', workspaceId)}/attachments/${publicId}`
        })
      }

      const body =
        message.text?.trim() || message.media?.caption?.trim() || `WhatsApp ${message.type} message`
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const windowState = getCustomerServiceWindowState({ lastInboundAt: message.timestamp })
      const [event] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId,
          seqNum,
          actorType: 'contact',
          actorId: contactId,
          actorName: phone,
          eventType: 'message',
          visibility: 'public',
          bodyMarkdown: body,
          attachmentsJson: storedAttachments,
          channelMetaJson: {
            channel: 'whatsapp',
            waMessageId: message.waMessageId,
            messageType: message.type,
            mediaId: message.media?.id ?? null,
            replyToMessageId: message.replyToMessageId ?? null,
            serviceWindowExpiresAt: windowState.expiresAt?.toISOString() ?? null,
            ...(createdConversation ? { isConversationCreated: true } : {})
          },
          createdAt: message.timestamp
        })
        .returning()
      for (const row of pendingAttachmentRows) await tx.insert(attachments).values(row)
      await tx.insert(whatsappMessages).values({
        workspaceId,
        connectionId,
        conversationId,
        timelineEventId: eventId,
        direction: 'inbound',
        waMessageId: message.waMessageId,
        messageType: message.type,
        mediaId: message.media?.id ?? null,
        status: 'received',
        createdAt: message.timestamp,
        updatedAt: now
      })
      await tx
        .update(conversations)
        .set({
          status: conversationIsOverQuota ? 'over_quota' : 'open',
          resolvedAt: null,
          lastEventId: eventId,
          lastEventAt: message.timestamp,
          lastCustomerMessageAt: message.timestamp,
          lastEventPreview: body.replace(/\s+/g, ' ').slice(0, 140),
          updatedAt: now
        })
        .where(eq(conversations.id, conversationId))
      const summaryRow = await loadConversationSummary({ tx, workspaceId, conversationId })
      return {
        deduplicated: false as const,
        createdConversation,
        event,
        summary: summaryRow,
        conversationId
      }
    })
  } catch (error) {
    if (stagedMedia) {
      await storageDriver.deleteObject(stagedMedia.storageKey).catch(() => {})
    }
    throw error
  }

  if ('blocked' in result) {
    if (stagedMedia) await storageDriver.deleteObject(stagedMedia.storageKey).catch(() => {})
    return { deduplicated: true, blocked: true, conversationId: null }
  }

  if (result.deduplicated && stagedMedia) {
    await storageDriver.deleteObject(stagedMedia.storageKey).catch(() => {})
  }

  if (!result.deduplicated && result.event) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(result.event)
    })
    if (result.summary)
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: result.summary })
    if (result.createdConversation && result.conversationId) {
      await maybeEmitOutOfOfficeReply({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId: result.conversationId
      })
    }
  }
  return {
    deduplicated: result.deduplicated,
    conversationId: result.conversationId ? toPublicId('conversation', result.conversationId) : null
  }
}

export async function updateWhatsappMessageStatuses({
  dbClients,
  workspaceId,
  connectionId,
  statuses
}: {
  dbClients: DbClients
  workspaceId: string
  connectionId: string
  statuses: Array<{ waMessageId: string; status: string; timestamp: Date }>
}) {
  if (!statuses.length) return { updated: 0 }
  let updated = 0
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    for (const status of statuses) {
      const rows = await tx
        .update(whatsappMessages)
        .set({ status: status.status, updatedAt: status.timestamp })
        .where(
          and(
            eq(whatsappMessages.workspaceId, workspaceId),
            eq(whatsappMessages.connectionId, connectionId),
            eq(whatsappMessages.waMessageId, status.waMessageId)
          )
        )
        .returning({ id: whatsappMessages.id, timelineEventId: whatsappMessages.timelineEventId })
      updated += rows.length
      const mapped =
        status.status === 'read' || status.status === 'delivered' || status.status === 'failed'
          ? status.status
          : status.status === 'sent'
            ? 'sent'
            : null
      if (mapped) {
        for (const row of rows) {
          if (!row.timelineEventId) continue
          await tx
            .update(timelineEvents)
            .set({ deliveryStatus: mapped })
            .where(
              and(
                eq(timelineEvents.workspaceId, workspaceId),
                eq(timelineEvents.id, row.timelineEventId)
              )
            )
        }
      }
    }
  })
  return { updated }
}

export async function deleteWhatsappConnection({
  dbClients,
  env,
  workspaceId,
  connectionId,
  userId
}: {
  dbClients: DbClients
  env?: AppEnv | undefined
  workspaceId: string
  connectionId: string
  userId: string
}) {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels',
    env
  })
  if (!access) return { ok: false as const, statusCode: 403 as const, error: 'Admin role required' }
  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
    tx
      .delete(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId),
          eq(channelConnections.provider, 'whatsapp')
        )
      )
      .returning({ id: channelConnections.id })
  )
  if (!deleted.length) {
    return { ok: false as const, statusCode: 404 as const, error: 'WhatsApp connection not found' }
  }
  return { ok: true as const, data: { deleted: true } }
}

export async function dispatchOutboundWhatsappMessage({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  conversationId,
  bodyMarkdown,
  timelineEventId,
  logger
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env?: AppEnv | undefined
  workspaceId: string
  conversationId: string
  bodyMarkdown: string
  timelineEventId?: string | undefined
  logger?: AppLogger | undefined
}) {
  if (env && !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whatsapp' }))) {
    return { sent: false as const, error: featureError('whatsapp') }
  }
  const context = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conversation] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (conversation?.channel !== 'whatsapp') return null
    const [identity] = await tx
      .select({ identifier: contactIdentities.identifier })
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.contactId, conversation.contactId),
          eq(contactIdentities.provider, 'whatsapp')
        )
      )
      .limit(1)
    const [connection] = await tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.provider, 'whatsapp'),
          eq(channelConnections.status, 'active')
        )
      )
      .orderBy(desc(channelConnections.createdAt))
      .limit(1)
    const [lastInbound] = await tx
      .select({ createdAt: whatsappMessages.createdAt })
      .from(whatsappMessages)
      .where(
        and(
          eq(whatsappMessages.workspaceId, workspaceId),
          eq(whatsappMessages.conversationId, conversationId),
          eq(whatsappMessages.direction, 'inbound')
        )
      )
      .orderBy(desc(whatsappMessages.createdAt))
      .limit(1)
    return { conversation, identity, connection, lastInboundAt: lastInbound?.createdAt ?? null }
  })
  if (!context?.connection || !context.identity)
    return { sent: false as const, error: 'No active WhatsApp recipient or connection' }

  const config = decryptConfig(context.connection, keyConfig)
  const client = createWhatsAppCloudClient({
    config,
    ...(env?.SUBIZA_SSRF_ALLOWLIST ? { allowlist: env.SUBIZA_SSRF_ALLOWLIST } : {})
  })
  const mode = getCustomerServiceWindowState({ lastInboundAt: context.lastInboundAt }).open
    ? 'freeform'
    : 'template_required'
  let result: { waMessageId: string }
  let templateName: string | null = null
  try {
    if (mode === 'freeform') {
      result = await client.sendTextMessage({ to: context.identity.identifier, text: bodyMarkdown })
    } else {
      if (!config.defaultTemplateName)
        return {
          sent: false as const,
          error: '24h window closed and no default template configured'
        }
      templateName = config.defaultTemplateName
      result = await client.sendTemplateMessage({
        to: context.identity.identifier,
        templateName,
        bodyVariables: [bodyMarkdown.replace(/\s+/g, ' ').slice(0, 900)]
      })
    }
  } catch (error) {
    return {
      sent: false as const,
      error: error instanceof Error ? error.message : 'WhatsApp send failed'
    }
  }

  const outboundConnectionId = context.connection.id
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx.insert(whatsappMessages).values({
      workspaceId,
      connectionId: outboundConnectionId,
      conversationId,
      timelineEventId: timelineEventId ?? null,
      direction: 'outbound',
      waMessageId: result.waMessageId || null,
      messageType: templateName ? 'template' : 'text',
      status: 'sent',
      templateName,
      updatedAt: new Date()
    })
  })
  logger?.info({ workspaceId, conversationId, mode }, 'WhatsApp outbound message sent')
  return { sent: true as const, mode, waMessageId: result.waMessageId }
}

export function csatToken({
  secret,
  workspaceId,
  conversationId,
  contactId
}: {
  secret: string
  workspaceId: string
  conversationId: string
  contactId: string
}) {
  const payload = `${workspaceId}.${conversationId}.${contactId}`
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('hex')}`
}
