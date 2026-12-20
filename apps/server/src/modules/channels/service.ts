import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  createEmailChannelAdapter,
  detectAutoReply,
  type EmailConnectionConfig,
  type EmailWebhookConnectionConfig,
  generateReplyToAddress,
  generateRfcMessageId,
  htmlToPlainMarkdown,
  type ImapConnectionTarget,
  markdownToSafeHtml,
  type NormalizedInboundEmail,
  normalizeEmailSubject,
  normalizeMessageId,
  type OutboundEmailAttachment,
  resolveThreadFromCandidates,
  sanitizeEmailHtml,
  stripHtmlQuotedBlocks,
  stripQuotedReplyAndSignature
} from '@subiza/channels'
import {
  and,
  asc,
  attachments,
  channelConnections,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  desc,
  emailThreadRefs,
  eq,
  inArray,
  timelineEvents,
  withWorkspace,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import {
  type AttachmentDto,
  type EmailConnectionSummaryDto,
  type EmailPreviewResponseDto,
  type EmailWebhookProvider,
  generateUuidV7,
  toPublicId
} from '@subiza/shared'
import { renderSupportReplyEmail } from '../../emails/render'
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
import {
  isEmailOAuthConfig,
  resolveUsableEmailConnectionConfig,
  type StoredEmailConnectionConfig
} from './email-oauth-service'
import type { CreateEmailConnectionBody, EmailPreviewBody } from './model'

function buildWebhookUrl(
  appUrl: string,
  webhookProvider: EmailWebhookProvider,
  workspaceUuid: string
): string {
  const base = appUrl.replace(/\/+$/, '')
  const wsPublicId = toPublicId('workspace', workspaceUuid)
  return `${base}/api/v1/webhooks/email/${webhookProvider}/${wsPublicId}`
}

function decryptConnectionConfig({
  row,
  keyConfig
}: {
  row: typeof channelConnections.$inferSelect
  keyConfig: KeyRingConfig
}): StoredEmailConnectionConfig {
  const rawJson = decryptSecret({
    ciphertext: row.configEncrypted,
    workspaceId: row.workspaceId,
    keyConfig
  })
  return JSON.parse(rawJson) as StoredEmailConnectionConfig
}

function toConnectionSummary({
  row,
  config,
  appUrl
}: {
  row: typeof channelConnections.$inferSelect
  config: StoredEmailConnectionConfig
  appUrl: string
}): EmailConnectionSummaryDto {
  return {
    id: toPublicId('channelConnection', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    provider: config.provider,
    name: row.name,
    status: row.status,
    fromEmail: isEmailOAuthConfig(config) ? config.emailAddress : config.fromEmail,
    fromName: isEmailOAuthConfig(config)
      ? (config.fromName ?? config.emailAddress)
      : config.fromName,
    replyDomain: config.replyDomain,
    ...(config.provider === 'email_webhook'
      ? {
          webhookProvider: config.webhookProvider,
          webhookUrl: buildWebhookUrl(appUrl, config.webhookProvider, row.workspaceId)
        }
      : {}),
    lastHealthCheckAt: row.lastHealthCheckAt ? row.lastHealthCheckAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export type ListEmailConnectionsResult =
  | { ok: true; data: { connections: EmailConnectionSummaryDto[] } }
  | { ok: false; statusCode: 403; error: string }

export async function listEmailConnections({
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
}): Promise<ListEmailConnectionsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          inArray(channelConnections.provider, [
            'email_webhook',
            'email_imap_smtp',
            'email_oauth_gmail',
            'email_oauth_microsoft'
          ])
        )
      )
      .orderBy(desc(channelConnections.createdAt))
  })

  const connections = rows.map((row) => {
    const config = decryptConnectionConfig({ row, keyConfig })
    return toConnectionSummary({ row, config, appUrl: env.APP_URL })
  })

  return { ok: true, data: { connections } }
}

export type CreateEmailConnectionResult =
  | { ok: true; data: { connection: EmailConnectionSummaryDto } }
  | { ok: false; statusCode: 403; error: string }

export async function createEmailConnection({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: AppEnv
  workspaceId: string
  userId: string
  input: CreateEmailConnectionBody
}): Promise<CreateEmailConnectionResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }
  if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'emailChannel' }))) {
    return { ok: false, statusCode: 403, error: featureError('emailChannel') }
  }

  const config: EmailConnectionConfig =
    input.provider === 'email_webhook'
      ? {
          provider: 'email_webhook',
          ...input.config
        }
      : {
          provider: 'email_imap_smtp',
          ...input.config
        }

  const configEncrypted = encryptSecret({
    plaintext: JSON.stringify(config),
    workspaceId,
    keyConfig
  })

  const now = new Date()
  const [inserted] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .insert(channelConnections)
      .values({
        id: generateUuidV7(),
        workspaceId,
        provider: input.provider,
        name: input.name,
        configEncrypted,
        status: 'active',
        metadataJson: {},
        createdAt: now,
        updatedAt: now
      })
      .returning()
  })

  if (!inserted) {
    throw new Error('Failed to create email channel connection')
  }

  return {
    ok: true,
    data: {
      connection: toConnectionSummary({ row: inserted, config, appUrl: env.APP_URL })
    }
  }
}

export type DeleteEmailConnectionResult =
  { ok: true; data: { deleted: boolean } } | { ok: false; statusCode: 403 | 404; error: string }

export async function deleteEmailConnection({
  dbClients,
  workspaceId,
  connectionId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  connectionId: string
  userId: string
}): Promise<DeleteEmailConnectionResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .delete(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId),
          inArray(channelConnections.provider, [
            'email_webhook',
            'email_imap_smtp',
            'email_oauth_gmail',
            'email_oauth_microsoft'
          ])
        )
      )
      .returning({ id: channelConnections.id })
  })

  if (deleted.length === 0) {
    return { ok: false, statusCode: 404, error: 'Channel connection not found' }
  }

  return { ok: true, data: { deleted: true } }
}

export type TestEmailConnectionResult =
  | { ok: true; data: { connected: boolean; message: string } }
  | { ok: false; statusCode: 403 | 404 | 422; error: string }

export async function testEmailConnection({
  dbClients,
  keyConfig,
  env,
  workspaceId,
  connectionId,
  userId
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env: AppEnv
  workspaceId: string
  connectionId: string
  userId: string
}): Promise<TestEmailConnectionResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'channels',
    env
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Admin role required' }
  if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'emailChannel' }))) {
    return { ok: false, statusCode: 403, error: featureError('emailChannel') }
  }

  const [row] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId),
          inArray(channelConnections.provider, [
            'email_webhook',
            'email_imap_smtp',
            'email_oauth_gmail',
            'email_oauth_microsoft'
          ])
        )
      )
      .limit(1)
  )
  if (!row) return { ok: false, statusCode: 404, error: 'Channel connection not found' }

  try {
    const usableConfig = await resolveUsableEmailConnectionConfig({
      dbClients,
      keyConfig,
      row
    })
    const adapter = createEmailChannelAdapter(usableConfig)
    const verification = await adapter.verifyConnection()
    await withWorkspace({ db: dbClients.appDb, workspaceId }, (tx) =>
      tx
        .update(channelConnections)
        .set({ lastHealthCheckAt: new Date(), updatedAt: new Date() })
        .where(eq(channelConnections.id, row.id))
    )
    if (!verification.ok) {
      return {
        ok: true,
        data: {
          connected: false,
          message: verification.error ?? 'Email connection verification failed'
        }
      }
    }
    return { ok: true, data: { connected: true, message: 'Email connection verified' } }
  } catch (error) {
    return {
      ok: false,
      statusCode: 422,
      error: error instanceof Error ? error.message : 'Email connection test failed'
    }
  }
}

export type PreviewEmailReplyResult =
  { ok: true; data: EmailPreviewResponseDto } | { ok: false; statusCode: 403; error: string }

export async function previewEmailReply({
  dbClients,
  workspaceId,
  userId,
  userName,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  userName: string
  input: EmailPreviewBody
}): Promise<PreviewEmailReplyResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'channels'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Agent role required' }

  const [ws] = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
  })

  const safeBodyHtml = markdownToSafeHtml(input.bodyMarkdown)
  const rendered = await renderSupportReplyEmail({
    workspaceName: ws?.name ?? 'Subiza',
    agentName: input.agentName ?? userName,
    subject: input.subject || 'Support Reply',
    bodyHtml: safeBodyHtml || '<p></p>',
    conversationId: toPublicId('workspace', workspaceId)
  })

  return { ok: true, data: rendered }
}

export async function findWebhookConnectionSecrets({
  dbClients,
  keyConfig,
  workspaceId,
  provider
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  workspaceId: string
  provider: EmailWebhookProvider
}): Promise<EmailWebhookConnectionConfig[]> {
  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    return tx
      .select()
      .from(channelConnections)
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.provider, 'email_webhook'),
          eq(channelConnections.status, 'active')
        )
      )
  })

  const configs: EmailWebhookConnectionConfig[] = []
  for (const row of rows) {
    const config = decryptConnectionConfig({ row, keyConfig })
    if (config.provider === 'email_webhook' && config.webhookProvider === provider) {
      configs.push(config)
    }
  }
  return configs
}

export async function ingestInboundEmail({
  dbClients,
  keyConfig,
  realtimeHub,
  storageDriver,
  env,
  workspaceId,
  email,
  logger
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  realtimeHub: RealtimeHub
  storageDriver: StorageDriver
  env: AppEnv
  workspaceId: string
  email: NormalizedInboundEmail
  logger?: AppLogger
}): Promise<{
  ok: true
  deduplicated?: boolean
  suppressed?: boolean
  conversationId?: string
}> {
  if (!(await workspaceHasFeature({ dbClients, workspaceId, env, feature: 'emailChannel' }))) {
    logger?.info({ workspaceId }, 'Inbound email skipped: emailChannel not included in plan')
    return { ok: true, suppressed: true }
  }
  const autoReply = detectAutoReply(email.headers, email.from.email)
  if (autoReply.isAutoReply) {
    logger?.info(
      { workspaceId, from: email.from.email, reason: autoReply.reason },
      'Suppressed inbound auto-reply email to prevent reply loop'
    )
    return { ok: true, suppressed: true }
  }

  const normalizedMessageId =
    normalizeMessageId(email.messageId) ?? `<inbound-${generateUuidV7()}@subiza.local>`
  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })

  const sanitizedHtml = email.htmlBody ? sanitizeEmailHtml(email.htmlBody) : null
  const cleanHtmlForMarkdown = sanitizedHtml ? stripHtmlQuotedBlocks(sanitizedHtml) : ''
  const rawBodyText = email.textBody?.trim() || htmlToPlainMarkdown(cleanHtmlForMarkdown)
  const stripped = stripQuotedReplyAndSignature(rawBodyText)
  const finalBodyMarkdown = stripped.body || '(Empty email body)'
  const subjectNormalized = normalizeEmailSubject(email.subject) || '(No subject)'

  const preExistingRef = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({ conversationId: emailThreadRefs.conversationId })
      .from(emailThreadRefs)
      .where(
        and(
          eq(emailThreadRefs.workspaceId, workspaceId),
          eq(emailThreadRefs.messageIdHeader, normalizedMessageId)
        )
      )
      .limit(1)
    return row ?? null
  })
  if (preExistingRef) {
    return {
      ok: true,
      deduplicated: true,
      conversationId: toPublicId('conversation', preExistingRef.conversationId)
    }
  }

  // Stage validated inbound attachments to object storage before opening the DB transaction.
  const wsPublicId = toPublicId('workspace', workspaceId)
  const stagedAttachments: Array<{
    attId: string
    attPublicId: string
    storageKey: string
    safeFilename: string
    mimeType: string
    sizeBytes: number
  }> = []
  for (const att of email.attachments) {
    try {
      const validated = validateAttachmentUpload({
        filename: att.filename,
        mimeType: att.mimeType,
        bytes: att.content,
        maxBytes: env.UPLOAD_MAX_BYTES
      })
      const attId = generateUuidV7()
      const storageKey = `${workspaceId}/${attId}-${validated.safeFilename}`
      await storageDriver.putObject({
        key: storageKey,
        bytes: att.content,
        contentType: validated.mimeType
      })
      stagedAttachments.push({
        attId,
        attPublicId: toPublicId('attachment', attId),
        storageKey,
        safeFilename: validated.safeFilename,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes
      })
    } catch (err) {
      logger?.warn(
        {
          workspaceId,
          filename: att.filename,
          err: err instanceof Error ? err.message : String(err)
        },
        'Skipped unsupported or unsafe inbound email attachment'
      )
    }
  }

  let txResult:
    | { deduplicated: true; conversationId: string }
    | { blocked: true; conversationId: null }
    | {
        deduplicated: false
        createdConversation: boolean
        conversationId: string
        event: typeof timelineEvents.$inferSelect | undefined
        summary: Awaited<ReturnType<typeof loadConversationSummary>>
      }
  try {
    txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      // 1. Idempotent deduplication on (workspace_id, message_id_header)
      const [existingRef] = await tx
        .select({ conversationId: emailThreadRefs.conversationId })
        .from(emailThreadRefs)
        .where(
          and(
            eq(emailThreadRefs.workspaceId, workspaceId),
            eq(emailThreadRefs.messageIdHeader, normalizedMessageId)
          )
        )
        .limit(1)

      if (existingRef) {
        return { deduplicated: true as const, conversationId: existingRef.conversationId }
      }

      const [workspace] = await tx
        .select({ hmacSecretEncrypted: workspaces.hmacSecretEncrypted })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1)
      if (!workspace) {
        throw new Error('Workspace not found')
      }

      const hmacSecret = decryptSecret({
        ciphertext: workspace.hmacSecretEncrypted,
        workspaceId,
        keyConfig
      })

      // 2. Multi-heuristic threading: In-Reply-To -> References -> signed reply+<token>@
      const resolvedThread = await resolveThreadFromCandidates({
        inReplyTo: email.inReplyTo,
        references: email.references,
        toAddresses: [...email.to, ...(email.replyTo ?? [])],
        workspaceId,
        hmacSecret,
        lookupByMessageId: async (msgId) => {
          const [ref] = await tx
            .select({ conversationId: emailThreadRefs.conversationId })
            .from(emailThreadRefs)
            .where(
              and(
                eq(emailThreadRefs.workspaceId, workspaceId),
                eq(emailThreadRefs.messageIdHeader, msgId)
              )
            )
            .limit(1)
          return ref?.conversationId ?? null
        },
        verifyConversationExists: async (convId) => {
          const [conv] = await tx
            .select({ id: conversations.id })
            .from(conversations)
            .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, convId)))
            .limit(1)
          return Boolean(conv)
        }
      })

      // 3. Upsert Contact + Email Identity
      const senderEmail = email.from.email.trim().toLowerCase()
      const [existingIdentity] = await tx
        .select({ contactId: contactIdentities.contactId })
        .from(contactIdentities)
        .where(
          and(
            eq(contactIdentities.workspaceId, workspaceId),
            eq(contactIdentities.provider, 'email'),
            eq(contactIdentities.identifier, senderEmail)
          )
        )
        .limit(1)

      const now = new Date()
      let contactId = existingIdentity?.contactId
      if (!contactId) {
        const [contactByPrimary] = await tx
          .select({ id: contacts.id })
          .from(contacts)
          .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.primaryEmail, senderEmail)))
          .limit(1)

        if (contactByPrimary) {
          contactId = contactByPrimary.id
        } else {
          contactId = generateUuidV7()
          await tx.insert(contacts).values({
            id: contactId,
            workspaceId,
            name: email.from.name ?? senderEmail,
            primaryEmail: senderEmail,
            firstSeenAt: now,
            lastSeenAt: now,
            createdAt: now,
            updatedAt: now
          })
        }

        await tx.insert(contactIdentities).values({
          id: generateUuidV7(),
          workspaceId,
          contactId,
          provider: 'email',
          identifier: senderEmail,
          verifiedAt: now,
          createdAt: now
        })
      } else {
        await tx
          .update(contacts)
          .set({ lastSeenAt: now, updatedAt: now })
          .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      }

      // Spam-block enforcement at ingestion: mail from blocked contacts is silently dropped
      // before any conversation or timeline event is created. The sender receives no signal.
      const [contactBlockRow] = await tx
        .select({ blockedAt: contacts.blockedAt })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
        .limit(1)
      if (contactBlockRow?.blockedAt) {
        return { blocked: true as const, conversationId: null }
      }

      // 4. Create or reopen Conversation
      const createdConversation = !resolvedThread?.conversationId
      let conversationId = resolvedThread?.conversationId
      let conversationIsOverQuota = false
      if (!conversationId) {
        const quota = await reserveConversationQuota({ tx, entitlement, workspaceId, now })
        conversationIsOverQuota = !quota.allowed
        conversationId = generateUuidV7()
        await tx.insert(conversations).values({
          id: conversationId,
          workspaceId,
          contactId,
          channel: 'email',
          status: quota.allowed ? 'open' : 'over_quota',
          priority: 'normal',
          subject: email.subject.trim() || '(No subject)',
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

      // 5. Link staged inbound attachments inside DB transaction
      const eventId = generateUuidV7()
      const storedAttachments: AttachmentDto[] = stagedAttachments.map((staged) => ({
        id: staged.attPublicId,
        filename: staged.safeFilename,
        mimeType: staged.mimeType,
        sizeBytes: staged.sizeBytes,
        url: `/api/v1/workspaces/${wsPublicId}/attachments/${staged.attPublicId}`
      }))

      // 6. Insert Timeline Event & Thread Reference (before attachments so timeline_event_id FK exists)
      const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
      const [insertedEvent] = await tx
        .insert(timelineEvents)
        .values({
          id: eventId,
          workspaceId,
          conversationId,
          seqNum,
          actorType: 'contact',
          actorId: contactId,
          actorName: email.from.name ?? senderEmail,
          eventType: 'message',
          visibility: 'public',
          bodyMarkdown: finalBodyMarkdown,
          bodyHtmlSanitized: sanitizedHtml,
          attachmentsJson: storedAttachments,
          channelMetaJson: {
            channel: 'email',
            provider: email.provider,
            messageId: normalizedMessageId,
            subject: email.subject,
            from: senderEmail,
            to: email.to.map((t) => t.email),
            cc: email.cc.map((c) => c.email),
            matchedBy: resolvedThread?.matchedBy ?? 'new_thread',
            ...(createdConversation ? { isConversationCreated: true } : {})
          },
          createdAt: now
        })
        .returning()

      for (const staged of stagedAttachments) {
        await tx.insert(attachments).values({
          id: staged.attId,
          workspaceId,
          conversationId,
          timelineEventId: eventId,
          storageKey: staged.storageKey,
          filename: staged.safeFilename,
          mimeType: staged.mimeType,
          sizeBytes: staged.sizeBytes,
          uploadedByType: 'contact',
          uploadedById: contactId
        })
      }

      await tx
        .insert(emailThreadRefs)
        .values({
          id: generateUuidV7(),
          workspaceId,
          conversationId,
          messageIdHeader: normalizedMessageId,
          inReplyTo: email.inReplyTo ?? null,
          referencesHeaders: email.references,
          subjectNormalized,
          createdAt: now
        })
        .onConflictDoNothing()

      await tx
        .update(conversations)
        .set({
          // Never promote a newly quarantined or still-quarantined over_quota conversation to open.
          status: conversationIsOverQuota ? 'over_quota' : 'open',
          lastEventId: eventId,
          lastEventAt: now,
          lastCustomerMessageAt: now,
          lastEventPreview: finalBodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 140),
          updatedAt: now
        })
        .where(
          and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId))
        )

      const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
      return {
        deduplicated: false as const,
        createdConversation,
        conversationId,
        event: insertedEvent,
        summary
      }
    })
  } catch (error) {
    for (const staged of stagedAttachments) {
      await storageDriver.deleteObject(staged.storageKey).catch(() => {})
    }
    throw error
  }

  if ('blocked' in txResult && txResult.blocked) {
    // Dropped spam: clean up staged attachments and acknowledge without creating anything.
    for (const staged of stagedAttachments) {
      await storageDriver.deleteObject(staged.storageKey).catch(() => {})
    }
    logger?.info(
      { workspaceId, from: email.from.email },
      'Dropped inbound email from blocked contact'
    )
    return { ok: true, suppressed: true }
  }

  // The blocked variant returned above; narrow the union explicitly for the remaining flow.
  const outcome = txResult as Exclude<typeof txResult, { blocked: true }>

  if (outcome.deduplicated) {
    for (const staged of stagedAttachments) {
      await storageDriver.deleteObject(staged.storageKey).catch(() => {})
    }
    return {
      ok: true,
      deduplicated: true,
      conversationId: toPublicId('conversation', outcome.conversationId)
    }
  }

  if (outcome.event && outcome.summary) {
    const eventDto = mapTimelineEventRow(outcome.event)
    await realtimeHub.publishTimelineEvent({ workspaceId, event: eventDto })
    await realtimeHub.publishConversationUpdated({ workspaceId, conversation: outcome.summary })
    if (outcome.createdConversation) {
      await maybeEmitOutOfOfficeReply({
        dbClients,
        realtimeHub,
        workspaceId,
        conversationId: outcome.conversationId
      })
    }
    return {
      ok: true,
      conversationId: outcome.summary.id
    }
  }

  return { ok: true }
}

export interface DispatchOutboundEmailInput {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  storageDriver: StorageDriver
  env?: AppEnv | undefined
  workspaceId: string
  conversationId: string
  contactEmail: string | null
  contactName: string | null
  agentName: string
  subject: string
  bodyMarkdown: string
  cc?: string[] | undefined
  bcc?: string[] | undefined
  attachmentRows?: Array<{
    storageKey: string
    filename: string
    mimeType: string
  }>
}

export interface DispatchOutboundEmailResult {
  sent: boolean
  messageId?: string
  providerMessageId?: string
  error?: string
}

export async function dispatchOutboundEmailReply(
  input: DispatchOutboundEmailInput
): Promise<DispatchOutboundEmailResult> {
  if (!input.contactEmail) {
    return { sent: false, error: 'Contact has no email address' }
  }
  if (
    input.env &&
    !(await workspaceHasFeature({
      dbClients: input.dbClients,
      workspaceId: input.workspaceId,
      env: input.env,
      feature: 'emailChannel'
    }))
  ) {
    return { sent: false, error: featureError('emailChannel') }
  }

  const context = await withWorkspace(
    { db: input.dbClients.appDb, workspaceId: input.workspaceId },
    async (tx) => {
      const [conn] = await tx
        .select()
        .from(channelConnections)
        .where(
          and(
            eq(channelConnections.workspaceId, input.workspaceId),
            inArray(channelConnections.provider, [
              'email_webhook',
              'email_imap_smtp',
              'email_oauth_gmail',
              'email_oauth_microsoft'
            ]),
            eq(channelConnections.status, 'active')
          )
        )
        .orderBy(desc(channelConnections.createdAt))
        .limit(1)

      if (!conn) return null

      const [workspace] = await tx
        .select({
          name: workspaces.name,
          hmacSecretEncrypted: workspaces.hmacSecretEncrypted
        })
        .from(workspaces)
        .where(eq(workspaces.id, input.workspaceId))
        .limit(1)

      const refs = await tx
        .select({ messageIdHeader: emailThreadRefs.messageIdHeader })
        .from(emailThreadRefs)
        .where(
          and(
            eq(emailThreadRefs.workspaceId, input.workspaceId),
            eq(emailThreadRefs.conversationId, input.conversationId)
          )
        )
        .orderBy(asc(emailThreadRefs.createdAt))

      return { conn, workspace, refs }
    }
  )

  if (!context) {
    return { sent: false, error: 'No active email channel configured for workspace' }
  }

  const config = await resolveUsableEmailConnectionConfig({
    dbClients: input.dbClients,
    keyConfig: input.keyConfig,
    row: context.conn
  })
  const hmacSecret = context.workspace
    ? decryptSecret({
        ciphertext: context.workspace.hmacSecretEncrypted,
        workspaceId: input.workspaceId,
        keyConfig: input.keyConfig
      })
    : input.workspaceId

  const replyTo = generateReplyToAddress({
    workspaceId: input.workspaceId,
    conversationId: input.conversationId,
    replyDomain: config.replyDomain,
    secret: hmacSecret
  })

  const messageId = generateRfcMessageId(config.replyDomain)
  const refIds = context.refs.map((r) => r.messageIdHeader)
  const inReplyTo = refIds[refIds.length - 1]
  const normalizedSubject = input.subject.trim() || 'Support Reply'
  const finalSubject = /^re:/i.test(normalizedSubject)
    ? normalizedSubject
    : `Re: ${normalizedSubject}`

  const safeBodyHtml = markdownToSafeHtml(input.bodyMarkdown)
  const convPublicId = toPublicId('conversation', input.conversationId)
  const rendered = await renderSupportReplyEmail({
    workspaceName: context.workspace?.name ?? 'Subiza',
    agentName: input.agentName,
    subject: finalSubject,
    bodyHtml: safeBodyHtml || '<p></p>',
    conversationId: convPublicId
  })

  const outboundAttachments: OutboundEmailAttachment[] = []
  for (const att of input.attachmentRows ?? []) {
    const obj = await input.storageDriver.getObject(att.storageKey)
    if (obj) {
      outboundAttachments.push({
        filename: att.filename,
        mimeType: att.mimeType,
        content: obj.bytes
      })
    }
  }

  const adapter = createEmailChannelAdapter(config)
  const result = await adapter.sendOutbound({
    to: [{ email: input.contactEmail, ...(input.contactName ? { name: input.contactName } : {}) }],
    ...(input.cc && input.cc.length > 0 ? { cc: input.cc.map((email) => ({ email })) } : {}),
    ...(input.bcc && input.bcc.length > 0 ? { bcc: input.bcc.map((email) => ({ email })) } : {}),
    subject: finalSubject,
    html: rendered.html,
    text: rendered.text,
    replyTo,
    messageId,
    ...(inReplyTo ? { inReplyTo } : {}),
    ...(refIds.length > 0 ? { references: refIds.slice(-20) } : {}),
    ...(outboundAttachments.length > 0 ? { attachments: outboundAttachments } : {})
  })

  await withWorkspace({ db: input.dbClients.appDb, workspaceId: input.workspaceId }, async (tx) => {
    await tx
      .insert(emailThreadRefs)
      .values({
        id: generateUuidV7(),
        workspaceId: input.workspaceId,
        conversationId: input.conversationId,
        messageIdHeader: result.messageId,
        inReplyTo: inReplyTo ?? null,
        referencesHeaders: refIds.slice(-20),
        subjectNormalized: normalizeEmailSubject(finalSubject),
        createdAt: new Date()
      })
      .onConflictDoNothing()
  })

  return {
    sent: true,
    messageId: result.messageId,
    ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {})
  }
}

export async function loadImapTargets({
  dbClients,
  keyConfig,
  env
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}): Promise<ImapConnectionTarget[]> {
  const rows = await dbClients.adminDb
    .select()
    .from(channelConnections)
    .where(
      and(
        inArray(channelConnections.provider, [
          'email_imap_smtp',
          'email_oauth_gmail',
          'email_oauth_microsoft'
        ]),
        eq(channelConnections.status, 'active')
      )
    )

  const filtered: typeof rows = []
  for (const row of rows) {
    if (
      env &&
      !(await workspaceHasFeature({
        dbClients,
        workspaceId: row.workspaceId,
        env,
        feature: 'emailChannel'
      }))
    ) {
      continue
    }
    filtered.push(row)
  }
  rows.length = 0
  rows.push(...filtered)

  const targets: ImapConnectionTarget[] = []
  for (const row of rows) {
    try {
      const config = await resolveUsableEmailConnectionConfig({ dbClients, keyConfig, row })
      if (config.provider !== 'email_imap_smtp') continue
      targets.push({
        connectionId: row.id,
        workspaceId: row.workspaceId,
        config,
        state: {
          uidValidity: row.metadataJson?.uidValidity,
          lastUid: row.metadataJson?.lastUid
        }
      })
    } catch {
      // Skip connections that fail decryption under current keyring
    }
  }
  return targets
}

export async function saveImapTargetState({
  dbClients,
  connectionId,
  workspaceId,
  uidValidity,
  lastUid
}: {
  dbClients: DbClients
  connectionId: string
  workspaceId: string
  uidValidity: number
  lastUid: number
}): Promise<void> {
  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(channelConnections)
      .set({
        metadataJson: { uidValidity, lastUid, lastError: null },
        lastHealthCheckAt: new Date(),
        updatedAt: new Date()
      })
      .where(
        and(
          eq(channelConnections.workspaceId, workspaceId),
          eq(channelConnections.id, connectionId)
        )
      )
  })
}
