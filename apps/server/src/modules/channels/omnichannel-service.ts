import { randomBytes } from 'node:crypto'
import { decryptSecret, encryptSecret, type KeyRingConfig, safeOutboundFetch } from '@subiza/auth'
import {
  type ApiChannelConnectionConfig,
  createMetaClient,
  createTelegramClient,
  createTwilioSmsClient,
  type MetaConnectionConfig,
  signApiChannelPayload,
  type TelegramConnectionConfig,
  type TwilioSmsConnectionConfig
} from '@subiza/channels'
import {
  and,
  channelConnections,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  externalThreadLinks,
  inArray,
  sql,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type ConversationChannel,
  generateUuidV7,
  isValidUuid,
  safeParsePublicId,
  toPublicId
} from '@subiza/shared'
import {
  entitlementHasFeature,
  reserveConversationQuota,
  resolveWorkspaceEntitlement
} from '../../libs/entitlements'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'

export const OMNICHANNEL_PROVIDERS = [
  'instagram',
  'facebook_messenger',
  'telegram',
  'twilio_sms',
  'api_channel'
] as const

export type OmnichannelProvider = (typeof OMNICHANNEL_PROVIDERS)[number]

type ConnectionRow = typeof channelConnections.$inferSelect

export function decryptChannelConnectionConfig<T>(row: ConnectionRow, keyConfig: KeyRingConfig): T {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as T
}

function conversationChannelForProvider(provider: OmnichannelProvider): ConversationChannel {
  return provider === 'api_channel' ? 'api' : provider
}

function preview(body: string): string {
  return body.replace(/\s+/g, ' ').trim().slice(0, 140)
}

function normalizeFlexibleId(entity: 'workspace' | 'channelConnection' | 'event', value: string) {
  const trimmed = value.trim()
  if (isValidUuid(trimmed)) return trimmed.toLowerCase()
  return safeParsePublicId(entity, trimmed)
}

function identityProviderFor(provider: OmnichannelProvider) {
  return provider
}

function threadExternalId({
  provider,
  connectionId,
  externalConversationId,
  externalContactId
}: {
  provider: OmnichannelProvider
  connectionId: string
  externalConversationId?: string | undefined
  externalContactId: string
}) {
  return `${provider}:${connectionId}:${externalConversationId ?? externalContactId}`
}

export interface OmnichannelConnectionSummary {
  id: string
  workspaceId: string
  provider: string
  name: string
  status: string
  details: Record<string, string>
  webhookUrl: string | null
  lastHealthCheckAt: string | null
  createdAt: string
  updatedAt: string
}

function publicDetails(config: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => !/token|secret|key|password/i.test(key))
      .map(([key, value]) => [key, String(value)])
  )
}

function webhookPathForProvider(
  provider: OmnichannelProvider,
  connectionId: string,
  workspaceId: string
) {
  if (provider === 'instagram' || provider === 'facebook_messenger') {
    return `/api/v1/webhooks/channels/meta/${toPublicId('workspace', workspaceId)}`
  }
  const providerPath =
    provider === 'twilio_sms' ? 'twilio' : provider === 'api_channel' ? 'api' : 'telegram'
  return `/api/v1/webhooks/channels/${providerPath}/${toPublicId('channelConnection', connectionId)}`
}

export function mapOmnichannelConnection({
  row,
  config
}: {
  row: ConnectionRow
  config: Record<string, unknown>
}): OmnichannelConnectionSummary {
  return {
    id: toPublicId('channelConnection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: row.provider,
    name: row.name,
    status: row.status,
    details: publicDetails(config),
    webhookUrl: webhookPathForProvider(
      row.provider as OmnichannelProvider,
      row.id,
      row.workspaceId
    ),
    lastHealthCheckAt: row.lastHealthCheckAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listOmnichannelConnections({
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
          inArray(channelConnections.provider, [...OMNICHANNEL_PROVIDERS])
        )
      )
      .orderBy(desc(channelConnections.createdAt))
  )
  return rows.map((row) =>
    mapOmnichannelConnection({
      row,
      config: decryptChannelConnectionConfig<Record<string, unknown>>(row, keyConfig)
    })
  )
}

export async function createOmnichannelConnection({
  dbClients,
  keyConfig,
  workspaceId,
  provider,
  name,
  config
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  provider: OmnichannelProvider
  name: string
  config: Record<string, unknown>
}) {
  const storedConfig: Record<string, unknown> = { provider, ...config }
  if (provider === 'api_channel' && !storedConfig.signingSecret) {
    storedConfig.signingSecret = randomBytes(32).toString('hex')
  }
  if (provider === 'telegram' && !storedConfig.webhookSecretToken) {
    storedConfig.webhookSecretToken = randomBytes(24).toString('hex')
  }
  const row = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [created] = await tx
      .insert(channelConnections)
      .values({
        workspaceId,
        provider,
        name,
        configEncrypted: encryptSecret({
          plaintext: JSON.stringify(storedConfig),
          workspaceId,
          keyConfig
        }),
        status: 'active',
        metadataJson: {}
      })
      .returning()
    return created
  })
  if (!row) return null
  const createdSecrets: Record<string, string> = {}
  if (provider === 'telegram' && typeof storedConfig.webhookSecretToken === 'string') {
    createdSecrets.webhookSecretToken = storedConfig.webhookSecretToken
  }
  if (provider === 'api_channel' && typeof storedConfig.signingSecret === 'string') {
    createdSecrets.signingSecret = storedConfig.signingSecret
  }
  return {
    ...mapOmnichannelConnection({ row, config: storedConfig }),
    ...(Object.keys(createdSecrets).length > 0 ? { createdSecrets } : {})
  }
}

export async function deleteOmnichannelConnection({
  dbClients,
  workspaceId,
  connectionId
}: {
  dbClients: DbClients
  workspaceId: string
  connectionId: string
}) {
  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
    tx
      .delete(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId),
          inArray(channelConnections.provider, [...OMNICHANNEL_PROVIDERS])
        )
      )
      .returning({ id: channelConnections.id })
  )
  return deleted.length > 0
}

export async function testOmnichannelConnection({
  dbClients,
  keyConfig,
  workspaceId,
  connectionId,
  allowlist
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  connectionId: string
  allowlist?: string | undefined
}): Promise<{ ok: boolean; error?: string }> {
  const [connection] = await findOmnichannelConnection({
    dbClients,
    keyConfig,
    workspaceId,
    connectionId
  })
  if (!connection) return { ok: false, error: 'Connection not found' }
  const provider = connection.row.provider as OmnichannelProvider
  try {
    if (provider === 'instagram' || provider === 'facebook_messenger') {
      const res = await createMetaClient({
        config: connection.config as unknown as MetaConnectionConfig
      }).verifyConnection()
      return res
    }
    if (provider === 'telegram') {
      const res = await createTelegramClient({
        config: connection.config as unknown as TelegramConnectionConfig
      }).verifyConnection()
      return { ok: res.ok, ...(res.error ? { error: res.error } : {}) }
    }
    if (provider === 'twilio_sms') {
      const res = await createTwilioSmsClient({
        config: connection.config as unknown as TwilioSmsConnectionConfig
      }).verifyConnection()
      return res
    }
    const config = connection.config as unknown as ApiChannelConnectionConfig
    await safeOutboundFetch(config.callbackUrl, {
      method: 'HEAD',
      allowlist,
      timeoutMs: 5_000
    })
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Verification failed' }
  }
}

export async function findOmnichannelConnection({
  dbClients,
  keyConfig,
  workspaceId,
  provider,
  connectionId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  provider?: OmnichannelProvider | undefined
  connectionId?: string | undefined
}) {
  const normalizedConnectionId = connectionId
    ? normalizeFlexibleId('channelConnection', connectionId)
    : null
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.status, 'active'),
          ...(provider ? [eq(channelConnections.provider, provider)] : []),
          ...(normalizedConnectionId ? [eq(channelConnections.id, normalizedConnectionId)] : [])
        )
      )
      .orderBy(desc(channelConnections.createdAt))
  )
  return rows.map((row) => ({
    row,
    config: decryptChannelConnectionConfig<Record<string, unknown>>(row, keyConfig)
  }))
}

export interface IngestOmnichannelMessageInput {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  realtimeHub: RealtimeHub | null
  workspaceId: string
  provider: OmnichannelProvider
  connectionId: string
  externalMessageId: string
  externalContactId: string
  externalConversationId?: string | undefined
  contactName?: string | undefined
  contactEmail?: string | undefined
  contactPhone?: string | undefined
  text: string
  attachments?: Array<{
    url: string
    filename?: string | undefined
    mimeType?: string | undefined
    sizeBytes?: number | undefined
  }>
  replyToExternalMessageId?: string | undefined
  occurredAt?: Date | undefined
  metadata?: Record<string, unknown> | undefined
}

export async function ingestOmnichannelMessage({
  dbClients,
  env,
  realtimeHub,
  workspaceId,
  provider,
  connectionId,
  externalMessageId,
  externalContactId,
  externalConversationId,
  contactName,
  contactEmail,
  contactPhone,
  text,
  attachments = [],
  replyToExternalMessageId,
  occurredAt = new Date(),
  metadata = {}
}: IngestOmnichannelMessageInput) {
  const channel = conversationChannelForProvider(provider)
  const identityProvider = identityProviderFor(provider)
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
  if (!entitlementHasFeature(entitlement, 'integrations')) {
    return { deduplicated: true as const, conversationId: null }
  }
  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const now = new Date()
    let contactId: string
    const [identity] = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.provider, identityProvider),
          eq(contactIdentities.identifier, externalContactId)
        )
      )
      .limit(1)

    if (identity) {
      contactId = identity.contactId
      const [contact] = await tx
        .select({ blockedAt: contacts.blockedAt })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
        .limit(1)
      if (contact?.blockedAt) return { blocked: true as const }
      await tx
        .update(contacts)
        .set({
          ...(contactName ? { name: contactName } : {}),
          ...(contactEmail ? { primaryEmail: contactEmail } : {}),
          ...(contactPhone ? { phone: contactPhone } : {}),
          lastSeenAt: now,
          updatedAt: now
        })
        .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
    } else {
      contactId = generateUuidV7()
      await tx.insert(contacts).values({
        id: contactId,
        workspaceId,
        name: contactName ?? null,
        primaryEmail: contactEmail ?? null,
        phone: contactPhone ?? null,
        attributesJson: { [provider]: metadata },
        firstSeenAt: now,
        lastSeenAt: now
      })
      await tx.insert(contactIdentities).values({
        id: generateUuidV7(),
        workspaceId,
        contactId,
        provider: identityProvider,
        identifier: externalContactId,
        verifiedAt: now,
        metaJson: metadata
      })
    }

    const externalId = threadExternalId({
      provider,
      connectionId,
      externalConversationId,
      externalContactId
    })
    const [link] = await tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.provider, provider),
          eq(externalThreadLinks.externalId, externalId)
        )
      )
      .limit(1)

    let conversationId = link?.conversationId ?? null
    const createdConversation = !conversationId
    let conversationIsOverQuota = false
    if (!conversationId) {
      const quota = await reserveConversationQuota({ tx, entitlement, workspaceId, now })
      conversationIsOverQuota = !quota.allowed
      conversationId = generateUuidV7()
      await tx.insert(conversations).values({
        id: conversationId,
        workspaceId,
        contactId,
        channel,
        status: quota.allowed ? 'open' : 'over_quota',
        priority: 'normal',
        subject: text.slice(0, 80) || `${provider} conversation`,
        lastEventAt: occurredAt,
        lastEventPreview: preview(text),
        lastCustomerMessageAt: occurredAt,
        metadataJson: { externalConversationId: externalConversationId ?? null, connectionId },
        createdAt: now,
        updatedAt: now
      })
      await tx.insert(externalThreadLinks).values({
        id: generateUuidV7(),
        workspaceId,
        conversationId,
        provider,
        externalId,
        status: 'open',
        metaJson: {
          connectionId,
          externalContactId,
          externalConversationId: externalConversationId ?? null
        },
        createdAt: now,
        updatedAt: now
      })
    } else {
      const [existingStatus] = await tx
        .select({ status: conversations.status })
        .from(conversations)
        .where(
          and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
        )
        .limit(1)
      conversationIsOverQuota = existingStatus?.status === 'over_quota'
    }

    const recent = await tx
      .select({
        id: timelineEvents.id,
        meta: timelineEvents.channelMetaJson
      })
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId)
        )
      )
      .orderBy(desc(timelineEvents.seqNum))
      .limit(150)

    if (recent.some((row) => row.meta.externalMessageId === externalMessageId)) {
      return { deduplicated: true as const, conversationId }
    }

    const replyTarget = replyToExternalMessageId
      ? recent.find((row) => row.meta.externalMessageId === replyToExternalMessageId)
      : undefined

    const attachmentDtos = attachments.map((attachment, index) => ({
      id: `external-${externalMessageId}-${index}`,
      filename: attachment.filename ?? `attachment-${index + 1}`,
      mimeType: attachment.mimeType ?? 'application/octet-stream',
      sizeBytes: attachment.sizeBytes ?? 0,
      url: attachment.url
    }))

    const eventId = generateUuidV7()
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'contact',
        actorId: contactId,
        actorName: contactName ?? contactEmail ?? contactPhone ?? 'Customer',
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown: text,
        attachmentsJson: attachmentDtos,
        replyToEventId: replyTarget?.id ?? null,
        channelMetaJson: {
          provider,
          channel,
          connectionId,
          externalMessageId,
          externalContactId,
          externalConversationId: externalConversationId ?? null,
          replyToExternalMessageId: replyToExternalMessageId ?? null,
          contactId: toPublicId('contact', contactId),
          ...(createdConversation ? { isConversationCreated: true } : {}),
          ...metadata
        },
        createdAt: occurredAt
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        status: conversationIsOverQuota ? 'over_quota' : 'open',
        resolvedAt: null,
        lastEventId: eventId,
        lastEventAt: occurredAt,
        lastEventPreview: preview(text || attachmentDtos[0]?.filename || 'Attachment'),
        lastCustomerMessageAt: occurredAt,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { deduplicated: false as const, event, summary, conversationId }
  })

  if (!txResult.deduplicated && 'event' in txResult && txResult.event && realtimeHub) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(txResult.event)
    })
    if (txResult.summary) {
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
    }
  }

  return txResult
}

async function findEventByExternalMessageId({
  dbClients,
  workspaceId,
  externalMessageId
}: {
  dbClients: DbClients
  workspaceId: string
  externalMessageId: string
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          sql`${timelineEvents.channelMetaJson}->>'externalMessageId' = ${externalMessageId}`
        )
      )
      .orderBy(desc(timelineEvents.seqNum))
      .limit(1)
    return row ?? null
  })
}

export async function updateOmnichannelDeliveryStatus({
  dbClients,
  realtimeHub,
  workspaceId,
  externalMessageId,
  status,
  occurredAt = new Date(),
  error
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  externalMessageId: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  occurredAt?: Date | undefined
  error?: string | undefined
}) {
  const existing = await findEventByExternalMessageId({ dbClients, workspaceId, externalMessageId })
  if (!existing) return { updated: false as const }

  const currentRank = { sent: 1, delivered: 2, read: 3, failed: 4 }
  const existingStatus = existing.deliveryStatus as keyof typeof currentRank | null
  const nextStatus =
    status === 'failed' || !existingStatus || currentRank[status] >= currentRank[existingStatus]
      ? status
      : existingStatus

  const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(timelineEvents)
      .set({
        deliveryStatus: nextStatus,
        deliveredAt:
          nextStatus === 'delivered' || nextStatus === 'read'
            ? (existing.deliveredAt ?? occurredAt)
            : existing.deliveredAt,
        readAt: nextStatus === 'read' ? (existing.readAt ?? occurredAt) : existing.readAt,
        channelMetaJson: {
          ...(existing.channelMetaJson ?? {}),
          ...(error ? { deliveryError: error } : {})
        }
      })
      .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, existing.id)))
      .returning()
  )
  if (!updated) return { updated: false as const }

  if (realtimeHub) {
    await realtimeHub.publishMessageDelivery({
      workspaceId,
      conversationId: toPublicId('conversation', updated.conversationId),
      eventId: toPublicId('event', updated.id),
      deliveryStatus: nextStatus,
      deliveredAt: updated.deliveredAt?.toISOString() ?? null,
      readAt: updated.readAt?.toISOString() ?? null
    })
  }
  return { updated: true as const, event: updated }
}

export async function dispatchOutboundOmnichannelMessage({
  dbClients,
  keyConfig,
  env,
  realtimeHub,
  workspaceId,
  conversationId,
  timelineEventId,
  bodyMarkdown
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env?: Pick<AppEnv, 'APP_URL'> | undefined
  realtimeHub: RealtimeHub | null
  workspaceId: string
  conversationId: string
  timelineEventId: string
  bodyMarkdown: string
}) {
  const context = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    if (!conv) return null
    if (
      !['instagram', 'facebook_messenger', 'telegram', 'twilio_sms', 'api'].includes(conv.channel)
    ) {
      return null
    }

    const [event] = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, timelineEventId))
      )
      .limit(1)
    if (!event) return null

    const [identity] = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.contactId, conv.contactId),
          eq(
            contactIdentities.provider,
            conv.channel === 'api' ? 'api_channel' : (conv.channel as string)
          )
        )
      )
      .orderBy(desc(contactIdentities.createdAt))
      .limit(1)

    const [link] = await tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.conversationId, conversationId),
          eq(
            externalThreadLinks.provider,
            conv.channel === 'api' ? 'api_channel' : (conv.channel as string)
          )
        )
      )
      .orderBy(desc(externalThreadLinks.createdAt))
      .limit(1)

    let replyExternalMessageId: string | undefined
    if (event.replyToEventId) {
      const [replyEvent] = await tx
        .select({ meta: timelineEvents.channelMetaJson })
        .from(timelineEvents)
        .where(
          and(
            eq(timelineEvents.workspaceId, workspaceId),
            eq(timelineEvents.id, event.replyToEventId)
          )
        )
        .limit(1)
      const external = replyEvent?.meta.externalMessageId
      if (typeof external === 'string') replyExternalMessageId = external
    }

    return { conv, event, identity, link, replyExternalMessageId }
  })
  if (!context) return { sent: false as const, skipped: true as const }

  const provider = (
    context.conv.channel === 'api' ? 'api_channel' : context.conv.channel
  ) as OmnichannelProvider
  const connectionId =
    (context.link?.metaJson.connectionId as string | undefined) ??
    (typeof context.event.channelMetaJson.connectionId === 'string'
      ? context.event.channelMetaJson.connectionId
      : undefined)
  const connections = await findOmnichannelConnection({
    dbClients,
    keyConfig,
    workspaceId,
    provider,
    connectionId
  })
  const connection = connections[0]
  if (!connection) return { sent: false as const, error: 'No active channel connection' }

  const targetExternalId =
    (context.link?.metaJson.externalContactId as string | undefined) ?? context.identity?.identifier
  if (!targetExternalId) return { sent: false as const, error: 'No external contact identity' }

  let externalMessageId = ''
  let error: string | undefined
  try {
    if (provider === 'instagram' || provider === 'facebook_messenger') {
      const client = createMetaClient({
        config: connection.config as unknown as MetaConnectionConfig
      })
      const result = await client.sendTextMessage({
        recipientId: targetExternalId,
        text: bodyMarkdown,
        replyToExternalMessageId: context.replyExternalMessageId
      })
      externalMessageId = result.externalMessageId
    } else if (provider === 'telegram') {
      const client = createTelegramClient({
        config: connection.config as unknown as TelegramConnectionConfig
      })
      const result = await client.sendTextMessage({
        chatId:
          (context.link?.metaJson.externalConversationId as string | undefined) ?? targetExternalId,
        text: bodyMarkdown,
        replyToExternalMessageId: context.replyExternalMessageId
      })
      externalMessageId = result.externalMessageId
    } else if (provider === 'twilio_sms') {
      const twilioConfig = connection.config as unknown as TwilioSmsConnectionConfig
      const defaultStatusCallbackUrl = env?.APP_URL
        ? `${env.APP_URL.replace(/\/+$/, '')}/api/v1/webhooks/channels/twilio/${toPublicId('channelConnection', connection.row.id)}`
        : undefined
      const client = createTwilioSmsClient({
        config: {
          ...twilioConfig,
          statusCallbackUrl: twilioConfig.statusCallbackUrl ?? defaultStatusCallbackUrl
        }
      })
      const result = await client.sendSms({ to: targetExternalId, text: bodyMarkdown })
      externalMessageId = result.externalMessageId
    } else {
      const config = connection.config as unknown as ApiChannelConnectionConfig
      const event: Record<string, unknown> = {
        type: 'message.created',
        connectionId: connection.row.id,
        conversationId,
        externalConversationId: context.link?.metaJson.externalConversationId ?? null,
        externalContactId: targetExternalId,
        eventId: timelineEventId,
        bodyMarkdown,
        actorName: context.event.actorName,
        replyToExternalMessageId: context.replyExternalMessageId ?? null,
        attachments: context.event.attachmentsJson ?? [],
        createdAt: context.event.createdAt.toISOString()
      }
      const rawBody = JSON.stringify(event)
      const timestamp = Date.now()
      const { response } = await safeOutboundFetch(config.callbackUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-subiza-timestamp': String(timestamp),
          'x-subiza-signature': signApiChannelPayload({
            secret: config.signingSecret,
            timestamp,
            rawBody
          })
        },
        body: rawBody,
        timeoutMs: 10_000
      })
      if (!response.ok) throw new Error(`API channel callback failed (${response.status})`)
      externalMessageId = timelineEventId
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Provider delivery failed'
  }

  const meta = {
    ...(context.event.channelMetaJson ?? {}),
    ...(externalMessageId ? { externalMessageId } : {}),
    ...(error ? { deliveryError: error } : {})
  }
  const [updated] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(timelineEvents)
      .set({
        channelMetaJson: meta,
        deliveryStatus: error ? 'failed' : 'sent',
        deliveredAt: error ? null : context.event.deliveredAt
      })
      .where(
        and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, timelineEventId))
      )
      .returning()
  )
  if (updated && realtimeHub) {
    await realtimeHub.publishMessageDelivery({
      workspaceId,
      conversationId: toPublicId('conversation', conversationId),
      eventId: toPublicId('event', timelineEventId),
      deliveryStatus: error ? 'failed' : 'sent',
      deliveredAt: updated.deliveredAt?.toISOString() ?? null,
      readAt: updated.readAt?.toISOString() ?? null
    })
  }
  return { sent: !error, externalMessageId, error }
}
