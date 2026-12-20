import { createHmac, createPublicKey, verify as cryptoVerify, timingSafeEqual } from 'node:crypto'
import { decryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  buildWidgetContinuityEmail,
  generateReplyToAddress,
  shouldSendWidgetEmailContinuity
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
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { generateUuidV7, toPublicId } from '@subiza/shared'
import {
  reserveConversationQuota,
  resolveWorkspaceEntitlement,
  workspaceHasFeature
} from '../../libs/entitlements'
import type { AppLogger } from '../../libs/logger'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { sendSystemEmail } from '../../libs/system-email'
import { dispatchOutboundOmnichannelMessage } from '../channels/omnichannel-service'
import { dispatchOutboundWhatsappMessage } from '../channels/whatsapp'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { loadConversationSummary, mapTimelineEventRow } from '../conversations/service'
import { sendMobilePushNotifications } from '../engagement'

export const integrationJobNames = {
  echoExternalMessage: 'integrations.echo-external-message',
  discordPoll: 'integrations.discord-poll'
} as const

type ConnectionRow = typeof channelConnections.$inferSelect

export function decryptConnectionConfig<T>(row: ConnectionRow, keyConfig: KeyRingConfig): T {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as T
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function verifySlackSignature({
  signingSecret,
  timestamp,
  body,
  signature
}: {
  signingSecret: string
  timestamp: string | null
  body: string
  signature: string | null
}) {
  if (!timestamp || !signature) return false
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))
  if (!Number.isFinite(ageSeconds) || ageSeconds > 60 * 5) return false
  const expected = `v0=${createHmac('sha256', signingSecret).update(`v0:${timestamp}:${body}`).digest('hex')}`
  return safeEqual(expected, signature)
}

export function verifyDiscordSignature({
  publicKey,
  timestamp,
  body,
  signature
}: {
  publicKey: string
  timestamp: string | null
  body: string
  signature: string | null
}) {
  if (
    !timestamp ||
    !signature ||
    !/^[0-9a-f]{64}$/i.test(publicKey) ||
    !/^[0-9a-f]{128}$/i.test(signature)
  )
    return false
  try {
    // Discord publishes the raw 32-byte Ed25519 key; Node needs the standard SPKI prefix around it.
    const der = Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'),
      Buffer.from(publicKey, 'hex')
    ])
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' })
    return cryptoVerify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, 'hex'))
  } catch {
    return false
  }
}

async function findOrCreateContact({
  dbClients,
  workspaceId,
  provider,
  externalUserId,
  displayName,
  meta
}: {
  dbClients: DbClients
  workspaceId: string
  provider: 'slack' | 'discord'
  externalUserId: string
  displayName: string
  meta: Record<string, unknown>
}) {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [identity] = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.provider, provider),
          eq(contactIdentities.identifier, externalUserId)
        )
      )
      .limit(1)
    if (identity) {
      await tx
        .update(contacts)
        .set({ lastSeenAt: new Date(), updatedAt: new Date() })
        .where(eq(contacts.id, identity.contactId))
      return identity.contactId
    }
    const contactId = generateUuidV7()
    await tx.insert(contacts).values({
      id: contactId,
      workspaceId,
      name: displayName,
      attributesJson: { [provider]: meta }
    })
    await tx.insert(contactIdentities).values({
      workspaceId,
      contactId,
      provider,
      identifier: externalUserId,
      verifiedAt: new Date(),
      metaJson: meta
    })
    return contactId
  })
}

function preview(body: string) {
  return body.replace(/\s+/g, ' ').trim().slice(0, 140)
}

export function externalThreadKey(input: {
  provider: 'slack' | 'discord'
  channelId: string
  threadId?: string | null | undefined
}) {
  return `${input.provider}:${input.channelId}:${input.threadId ?? 'channel'}`
}

export async function resolveSlackUserName(botToken: string, userId: string) {
  try {
    const url = new URL('https://slack.com/api/users.info')
    url.searchParams.set('user', userId)
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${botToken}` },
      signal: AbortSignal.timeout(1500)
    })
    const payload = (await response.json()) as {
      ok?: boolean
      user?: { real_name?: string; profile?: { display_name?: string; real_name?: string } }
    }
    return (
      payload.user?.profile?.display_name ??
      payload.user?.profile?.real_name ??
      payload.user?.real_name ??
      null
    )
  } catch {
    return null
  }
}

export async function ingestExternalMessage({
  dbClients,
  realtimeHub,
  workspaceId,
  provider,
  connectionId,
  channelId,
  threadId,
  messageId,
  authorId,
  authorName,
  bodyMarkdown,
  authorMeta = {},
  env
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  workspaceId: string
  provider: 'slack' | 'discord'
  connectionId: string
  channelId: string
  threadId?: string | null | undefined
  messageId: string
  authorId: string
  authorName: string
  bodyMarkdown: string
  authorMeta?: Record<string, unknown>
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}) {
  if (
    env &&
    !(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'integrations' }))
  ) {
    return { deduplicated: true as const, conversationId: null }
  }

  const externalId = externalThreadKey({ provider, channelId, threadId })
  const contactId = await findOrCreateContact({
    dbClients,
    workspaceId,
    provider,
    externalUserId: authorId,
    displayName: authorName,
    meta: authorMeta
  })

  const entitlement = env
    ? await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })
    : null
  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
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
      const quota = entitlement
        ? await reserveConversationQuota({ tx, entitlement, workspaceId })
        : { allowed: true }
      conversationIsOverQuota = !quota.allowed
      conversationId = generateUuidV7()
      await tx.insert(conversations).values({
        id: conversationId,
        workspaceId,
        contactId,
        channel: provider,
        status: quota.allowed ? 'open' : 'over_quota',
        priority: 'normal',
        subject: bodyMarkdown.slice(0, 80) || `${provider} conversation`,
        lastEventPreview: preview(bodyMarkdown),
        lastEventAt: new Date()
      })
      await tx.insert(externalThreadLinks).values({
        workspaceId,
        conversationId,
        provider,
        externalId,
        status: 'open',
        metaJson: { connectionId, channelId, threadId: threadId ?? null }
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

    // Webhook providers retry aggressively. A bounded scan of recent events gives us idempotent ingestion
    // without requiring another uniqueness migration for provider message IDs.
    const recent = await tx
      .select({ meta: timelineEvents.channelMetaJson })
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId)
        )
      )
      .orderBy(desc(timelineEvents.seqNum))
      .limit(100)
    if (recent.some((row) => row.meta.externalMessageId === messageId))
      return { deduplicated: true as const }

    const eventId = generateUuidV7()
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const now = new Date()
    const [event] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'contact',
        actorId: contactId,
        actorName: authorName,
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown,
        channelMetaJson: {
          provider,
          connectionId,
          externalMessageId: messageId,
          externalChannelId: channelId,
          externalThreadId: threadId ?? null,
          ...(createdConversation ? { isConversationCreated: true } : {})
        },
        createdAt: now
      })
      .returning()
    await tx
      .update(conversations)
      .set({
        status: conversationIsOverQuota ? 'over_quota' : 'open',
        resolvedAt: null,
        lastEventId: eventId,
        lastEventAt: now,
        lastEventPreview: preview(bodyMarkdown),
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return { deduplicated: false as const, event, summary, conversationId }
  })

  if (!txResult.deduplicated && txResult.event && realtimeHub) {
    await realtimeHub.publishTimelineEvent({
      workspaceId,
      event: mapTimelineEventRow(txResult.event)
    })
    if (txResult.summary)
      await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  }
  return {
    deduplicated: txResult.deduplicated,
    conversationId: 'conversationId' in txResult ? txResult.conversationId : null
  }
}

async function postSlackMessage({
  token,
  channel,
  threadTs,
  text
}: {
  token: string
  channel: string
  threadTs?: string | null | undefined
  text: string
}) {
  const response = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ channel, text, ...(threadTs ? { thread_ts: threadTs } : {}) })
  })
  const payload = (await response.json()) as { ok?: boolean; error?: string; ts?: string }
  if (!response.ok || !payload.ok) throw new Error(payload.error ?? `Slack HTTP ${response.status}`)
  return payload
}

async function postDiscordMessage({
  token,
  channelId,
  text
}: {
  token: string
  channelId: string
  text: string
}) {
  const response = await fetch(
    `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`,
    {
      method: 'POST',
      headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ content: text.slice(0, 2000) })
    }
  )
  if (!response.ok) throw new Error(`Discord HTTP ${response.status}`)
  return (await response.json()) as { id?: string }
}

function markdownToSimpleHtml(markdown: string): string {
  const escaped = markdown
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br/>')}</p>`)
    .join('')
}

/**
 * Sends widget replies by email when the visitor is no longer connected. The signed
 * Reply-To subaddress preserves exact conversation threading even when mail clients drop
 * In-Reply-To/References headers.
 */
export async function maybeSendWidgetEmailContinuity({
  dbClients,
  keyConfig,
  realtimeHub,
  workspaceId,
  conversationId,
  timelineEventId,
  bodyMarkdown,
  env,
  logger
}: {
  dbClients: DbClients
  keyConfig?: KeyRingConfig | undefined
  realtimeHub: RealtimeHub | undefined
  workspaceId: string
  conversationId: string
  timelineEventId: string
  bodyMarkdown: string
  env: AppEnv
  logger: AppLogger
}): Promise<boolean> {
  const replyDomain = env.MAIL_FROM?.split('@')[1]?.trim().toLowerCase()
  if (!replyDomain) return false

  const context = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({
        channel: conversations.channel,
        subject: conversations.subject,
        contactEmail: contacts.primaryEmail,
        contactId: contacts.id,
        contactLastSeenAt: contacts.lastSeenAt,
        workspaceName: workspaces.name,
        hmacSecretEncrypted: workspaces.hmacSecretEncrypted,
        eventActorName: timelineEvents.actorName,
        continuitySent: timelineEvents.channelMetaJson
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .innerJoin(workspaces, eq(conversations.workspaceId, workspaces.id))
      .innerJoin(
        timelineEvents,
        and(
          eq(timelineEvents.conversationId, conversations.id),
          eq(timelineEvents.id, timelineEventId)
        )
      )
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))
      .limit(1)
    return row ?? null
  })
  if (!context) return false

  const continuityMeta = context.continuitySent as { continuityEmailSentAt?: string } | null
  const shouldSend = shouldSendWidgetEmailContinuity({
    channel: context.channel,
    contactEmail: context.contactEmail,
    widgetConnected:
      realtimeHub?.isWidgetContactOnline(workspaceId, toPublicId('contact', context.contactId)) ??
      false,
    disconnectedSince:
      realtimeHub?.getWidgetContactDisconnectedSince(
        workspaceId,
        toPublicId('contact', context.contactId)
      ) ?? context.contactLastSeenAt,
    thresholdMinutes: 2,
    alreadySentForEvent: Boolean(continuityMeta?.continuityEmailSentAt)
  })
  if (!shouldSend || !context.contactEmail) return false

  const content = buildWidgetContinuityEmail({
    workspaceName: context.workspaceName,
    conversationSubject: context.subject,
    actorName: context.eventActorName ?? 'Support',
    bodyMarkdown
  })
  const replySecret =
    keyConfig && context.hmacSecretEncrypted
      ? decryptSecret({
          ciphertext: context.hmacSecretEncrypted,
          workspaceId,
          keyConfig
        })
      : env.BETTER_AUTH_SECRET
  const replyTo = generateReplyToAddress({
    workspaceId,
    conversationId,
    replyDomain,
    secret: replySecret
  })

  await sendSystemEmail({
    env,
    logger,
    to: context.contactEmail,
    subject: content.subject,
    text: content.text,
    html: markdownToSimpleHtml(content.text),
    replyTo,
    devLogContext: { type: 'widget_email_continuity', workspaceId, conversationId, replyTo }
  })

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .update(timelineEvents)
      .set({
        channelMetaJson: {
          ...((continuityMeta ?? {}) as Record<string, unknown>),
          continuityEmailSentAt: new Date().toISOString(),
          continuityReplyTo: replyTo
        }
      })
      .where(
        and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, timelineEventId))
      )
  )
  return true
}

export async function echoAgentMessageToExternalProviders({
  dbClients,
  keyConfig,
  realtimeHub,
  workspaceId,
  conversationId,
  timelineEventId,
  actorType,
  eventType,
  visibility,
  bodyMarkdown,
  env,
  logger
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  realtimeHub?: RealtimeHub | undefined
  env?: AppEnv | undefined
  logger?: AppLogger | undefined
  workspaceId: string
  conversationId: string
  timelineEventId?: string | undefined
  actorType: string
  eventType: string
  visibility: string
  bodyMarkdown: string
}) {
  if (
    !['agent', 'ai_agent', 'system'].includes(actorType) ||
    eventType !== 'message' ||
    visibility !== 'public'
  )
    return

  const allowIntegrations = env
    ? await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'integrations' })
    : true
  const allowWhatsapp = env
    ? await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'whatsapp' })
    : true
  const allowEmailChannel = env
    ? await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'emailChannel' })
    : true

  try {
    await sendMobilePushNotifications({ dbClients, workspaceId, conversationId, bodyMarkdown })
  } catch {
    // Push delivery is best-effort and must not block channel echoes.
  }

  // WhatsApp conversations use phone-number identities rather than thread links. The same
  // outbound hook enforces Meta's 24-hour customer-service window before sending.
  if (allowWhatsapp) {
    try {
      await dispatchOutboundWhatsappMessage({
        dbClients,
        keyConfig,
        env,
        workspaceId,
        conversationId,
        timelineEventId,
        bodyMarkdown
      })
    } catch {
      if (timelineEventId) {
        await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
          tx
            .update(timelineEvents)
            .set({ deliveryStatus: 'failed' })
            .where(
              and(
                eq(timelineEvents.workspaceId, workspaceId),
                eq(timelineEvents.id, timelineEventId)
              )
            )
        ).catch(() => undefined)
      }
    }
  }

  if (allowIntegrations && timelineEventId && realtimeHub) {
    try {
      await dispatchOutboundOmnichannelMessage({
        dbClients,
        keyConfig,
        env,
        realtimeHub,
        workspaceId,
        conversationId,
        timelineEventId,
        bodyMarkdown
      })
    } catch {
      // Social/SMS/API-channel delivery is best-effort inside the shared echo fan-out.
    }
  }

  if (allowEmailChannel && timelineEventId && env && logger) {
    try {
      await maybeSendWidgetEmailContinuity({
        dbClients,
        keyConfig,
        realtimeHub,
        workspaceId,
        conversationId,
        timelineEventId,
        bodyMarkdown,
        env,
        logger
      })
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error), conversationId },
        'Widget email continuity delivery failed'
      )
    }
  }

  if (!allowIntegrations) return

  const links = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(externalThreadLinks)
      .where(
        and(
          eq(externalThreadLinks.workspaceId, workspaceId),
          eq(externalThreadLinks.conversationId, conversationId)
        )
      )
  )

  for (const link of links) {
    if (link.provider !== 'slack' && link.provider !== 'discord') continue
    const meta = link.metaJson as {
      connectionId?: string
      channelId?: string
      threadId?: string | null
    }
    if (!meta.connectionId || !meta.channelId) continue
    const connectionId = meta.connectionId
    const [connection] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
      tx
        .select()
        .from(channelConnections)
        .where(
          and(
            eq(channelConnections.workspaceId, workspaceId),
            eq(channelConnections.id, connectionId),
            eq(channelConnections.status, 'active')
          )
        )
        .limit(1)
    )
    if (!connection) continue

    if (link.provider === 'slack') {
      try {
        const config = decryptConnectionConfig<{ botToken: string; alertsOnly?: boolean }>(
          connection,
          keyConfig
        )
        // Alerts-only Slack connections are intentionally not used as full conversation mirrors.
        if (config.alertsOnly) continue
        await postSlackMessage({
          token: config.botToken,
          channel: meta.channelId,
          threadTs: meta.threadId,
          text: bodyMarkdown
        })
      } catch (error) {
        logger?.warn(
          { err: error instanceof Error ? error.message : String(error), conversationId },
          'Slack outbound echo failed'
        )
      }
    } else {
      try {
        const config = decryptConnectionConfig<{ botToken: string }>(connection, keyConfig)
        await postDiscordMessage({
          token: config.botToken,
          channelId: meta.channelId,
          text: bodyMarkdown
        })
      } catch (error) {
        logger?.warn(
          { err: error instanceof Error ? error.message : String(error), conversationId },
          'Discord outbound echo failed'
        )
      }
    }
  }
}

export interface DiscordMessage {
  id: string
  content?: string
  attachments?: Array<{ url?: string }>
  author?: { id?: string; username?: string; global_name?: string; bot?: boolean }
}

export async function pollDiscordConnection({
  dbClients,
  realtimeHub,
  keyConfig,
  connection,
  env
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  keyConfig: KeyRingConfig
  connection: ConnectionRow
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}) {
  if (
    env &&
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: connection.workspaceId,
      env,
      feature: 'integrations'
    }))
  ) {
    return
  }
  const config = decryptConnectionConfig<{
    botToken: string
    guildId?: string
    defaultChannelId?: string
    channelIds?: string[]
  }>(connection, keyConfig)
  const configuredChannelIds = config.channelIds?.length
    ? config.channelIds
    : config.defaultChannelId
      ? [config.defaultChannelId]
      : []
  let activeThreadIds: string[] = []
  if (config.guildId) {
    // Discord threads are independent channels. Active-thread discovery keeps replies synchronized
    // without requiring a privileged Gateway worker or manually configuring every thread id.
    const threadsResponse = await fetch(
      `https://discord.com/api/v10/guilds/${encodeURIComponent(config.guildId)}/threads/active`,
      { headers: { authorization: `Bot ${config.botToken}` } }
    )
    if (threadsResponse.ok) {
      const payload = (await threadsResponse.json()) as { threads?: Array<{ id?: string }> }
      activeThreadIds = payload.threads?.flatMap((thread) => (thread.id ? [thread.id] : [])) ?? []
    }
  }
  const channelIds = [...new Set([...configuredChannelIds, ...activeThreadIds])]
  if (!channelIds.length) return

  const metadata = connection.metadataJson as {
    lastDiscordMessageId?: string
    discordChannelCursors?: Record<string, string>
  }
  const cursors = { ...(metadata.discordChannelCursors ?? {}) }
  let changed = false

  for (const channelId of channelIds) {
    const cursor =
      cursors[channelId] ??
      (channelId === config.defaultChannelId ? metadata.lastDiscordMessageId : undefined)
    const url = new URL(
      `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`
    )
    url.searchParams.set('limit', '50')
    if (cursor) url.searchParams.set('after', cursor)
    const response = await fetch(url, { headers: { authorization: `Bot ${config.botToken}` } })
    if (!response.ok) throw new Error(`Discord polling failed with HTTP ${response.status}`)
    const newestFirst = (await response.json()) as DiscordMessage[]
    if (!newestFirst.length) continue

    // First setup establishes a cursor instead of importing a large historical backlog into the inbox.
    if (!cursor) {
      const newestMessage = newestFirst[0]
      if (!newestMessage) continue
      cursors[channelId] = newestMessage.id
      changed = true
      continue
    }

    for (const message of newestFirst.reverse()) {
      cursors[channelId] = message.id
      changed = true
      const attachmentText = (message.attachments ?? [])
        .flatMap((attachment) => (attachment.url ? [attachment.url] : []))
        .join('\n')
      const content = [message.content?.trim(), attachmentText].filter(Boolean).join('\n')
      if (!content || message.author?.bot || !message.author?.id) continue
      await ingestExternalMessage({
        dbClients,
        realtimeHub,
        workspaceId: connection.workspaceId,
        provider: 'discord',
        connectionId: connection.id,
        channelId,
        messageId: message.id,
        authorId: message.author.id,
        authorName: message.author.global_name ?? message.author.username ?? 'Discord user',
        bodyMarkdown: content,
        authorMeta: { username: message.author.username },
        env
      })
    }
  }

  if (changed) {
    await withWorkspace(
      { db: dbClients.appDb, workspaceId: connection.workspaceId },
      async (tx) => {
        await tx
          .update(channelConnections)
          .set({
            metadataJson: { ...connection.metadataJson, discordChannelCursors: cursors },
            lastHealthCheckAt: new Date(),
            updatedAt: new Date()
          })
          .where(eq(channelConnections.id, connection.id))
      }
    )
  }
}

export async function pollAllDiscordConnections({
  dbClients,
  realtimeHub,
  keyConfig,
  onError,
  env
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub | null
  keyConfig: KeyRingConfig
  onError: (error: unknown) => void
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}) {
  const rows = await dbClients.adminDb
    .select()
    .from(channelConnections)
    .where(and(eq(channelConnections.provider, 'discord'), eq(channelConnections.status, 'active')))

  for (const connection of rows) {
    try {
      await pollDiscordConnection({ dbClients, realtimeHub, keyConfig, connection, env })
    } catch (error) {
      onError(error)
    }
  }
}
