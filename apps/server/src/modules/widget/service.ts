import { createHmac } from 'node:crypto'
import {
  decryptSecret,
  type KeyRingConfig,
  signWidgetToken,
  verifyWidgetUserHash
} from '@subiza/auth'
import {
  and,
  asc,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  type DbTransaction,
  desc,
  eq,
  isNull,
  proactiveWidgetTriggers,
  timelineEvents,
  withWorkspace,
  workspaceSequences,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import type {
  AttachmentDto,
  ConversationChannel,
  ConversationPriority,
  ConversationStatus,
  TimelineActorType,
  TimelineEventType,
  WidgetConfigResponse,
  WidgetInitResponse,
  WidgetMessageDto,
  WidgetSendMessageResponse
} from '@subiza/shared'
import {
  DEFAULT_BRAND_COLOR,
  generateUuidV7,
  isValidUuid,
  normalizeWidgetVisibility,
  resolveLauncherLabel,
  safeParsePublicId,
  toPublicId
} from '@subiza/shared'
import {
  reserveConversationQuota,
  resolveWorkspaceEntitlement,
  workspaceHasFeature
} from '../../libs/entitlements'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { aiJobNames } from '../ai/jobs'
import { maybeEmitOutOfOfficeReply } from '../automation/inbox-operations-service'
import { loadAttributeDefinitionsForScope, stripInvalidAttributes } from '../contacts/attributes'
import { mergeContactsTransactional } from '../contacts/service'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import {
  loadConversationSummary,
  mapTimelineEventRow,
  resolveAndLinkAttachments
} from '../conversations/service'
import { hasPublicHelpArticles } from '../help-center/service'
import type { WidgetInitBody, WidgetSendMessageBody } from './model'

function buildAttachmentAwarePreview(bodyMarkdown: string, attachments: AttachmentDto[]): string {
  const cleaned = bodyMarkdown.replace(/\s+/g, ' ').trim()
  if (cleaned) return cleaned.slice(0, 140)
  const first = attachments[0]
  if (!first) return 'Message'
  if (first.mimeType.startsWith('audio/')) return 'Voice message'
  if (first.mimeType.startsWith('image/')) return 'Image'
  return `Attachment: ${first.filename}`.slice(0, 140)
}

function toWidgetMessage(row: typeof timelineEvents.$inferSelect): WidgetMessageDto {
  return {
    id: toPublicId('event', row.id),
    conversationId: toPublicId('conversation', row.conversationId),
    seqNum: Number(row.seqNum),
    actorType: row.actorType as TimelineActorType,
    actorName: row.actorName,
    eventType: row.eventType as TimelineEventType,
    bodyMarkdown: row.bodyMarkdown,
    attachments: (row.attachmentsJson ?? []).map((att) => ({
      ...att,
      url: `/api/v1/widget/attachments/${encodeURIComponent(att.id)}`
    })),
    replyToEventId: row.replyToEventId ? toPublicId('event', row.replyToEventId) : null,
    deliveryStatus: (row.deliveryStatus as WidgetMessageDto['deliveryStatus']) ?? null,
    deliveredAt: row.deliveredAt?.toISOString() ?? null,
    readAt: row.readAt?.toISOString() ?? null,
    ...(Object.keys(row.interactivePayloadJson ?? {}).length > 0
      ? { interactivePayload: row.interactivePayloadJson }
      : {}),
    createdAt: row.createdAt.toISOString()
  }
}

async function resolveWorkspaceUuid({
  dbClients,
  identifier
}: {
  dbClients: DbClients
  identifier: string
}): Promise<string | null> {
  const trimmed = identifier.trim()
  if (isValidUuid(trimmed)) return trimmed.toLowerCase()

  const parsedPublic = safeParsePublicId('workspace', trimmed)
  if (parsedPublic) return parsedPublic

  // Slug resolution needs a minimal lookup before binding app.workspace_id for RLS queries
  const [row] = await dbClients.adminDb
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.slug, trimmed.toLowerCase()))
    .limit(1)

  return row?.id ?? null
}

async function findIdentityContactId({
  tx,
  workspaceId,
  provider,
  identifier
}: {
  tx: DbTransaction
  workspaceId: string
  provider: 'external_id' | 'anonymous_token'
  identifier: string
}): Promise<string | null> {
  const [row] = await tx
    .select({ contactId: contactIdentities.contactId })
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.workspaceId, workspaceId),
        eq(contactIdentities.provider, provider),
        eq(contactIdentities.identifier, identifier)
      )
    )
    .limit(1)
  return row?.contactId ?? null
}

export type WidgetInitResult =
  | { ok: true; data: WidgetInitResponse }
  | { ok: false; statusCode: 401 | 403 | 404 | 422; error: string }

export async function initWidgetSession({
  dbClients,
  env,
  keyConfig,
  realtimeHub,
  input
}: {
  dbClients: DbClients
  env: AppEnv
  keyConfig: KeyRingConfig
  realtimeHub?: RealtimeHub | undefined
  input: WidgetInitBody
}): Promise<WidgetInitResult> {
  const workspaceUuid = await resolveWorkspaceUuid({
    dbClients,
    identifier: input.workspaceId
  })
  if (!workspaceUuid) {
    return { ok: false, statusCode: 404, error: 'Workspace not found' }
  }

  const [allowWhiteLabel, hasPublicArticles] = await Promise.all([
    workspaceHasFeature({
      dbClients,
      workspaceId: workspaceUuid,
      env,
      feature: 'whiteLabel'
    }),
    hasPublicHelpArticles({
      dbClients,
      env,
      workspaceId: workspaceUuid
    })
  ])

  const txOutcome = await withWorkspace(
    { db: dbClients.appDb, workspaceId: workspaceUuid },
    async (tx) => {
      const [workspace] = await tx
        .select({
          id: workspaces.id,
          name: workspaces.name,
          status: workspaces.status,
          settingsJson: workspaces.settingsJson,
          logoUrl: workspaces.logoUrl,
          whiteLabelHidePoweredBy: workspaces.whiteLabelHidePoweredBy,
          prechatConfigJson: workspaces.prechatConfigJson,
          hmacSecretEncrypted: workspaces.hmacSecretEncrypted
        })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceUuid))
        .limit(1)

      if (!workspace) {
        return { ok: false, statusCode: 404, error: 'Workspace not found' } as const
      }
      if (workspace.status !== 'active') {
        return { ok: false, statusCode: 403, error: 'Workspace is suspended' } as const
      }

      let anonymousToken = input.anonymousToken?.trim() || generateUuidV7()
      let contactId: string
      let merged = false
      let mergeEvents: Awaited<ReturnType<typeof mergeContactsTransactional>>['createdEvents'] = []
      const now = new Date()

      // Custom attributes from the widget are validated leniently: values that violate a
      // typed definition are dropped rather than rejecting the customer bootstrap.
      const attributeDefinitions = await loadAttributeDefinitionsForScope({
        tx,
        workspaceId: workspaceUuid,
        scope: 'contact'
      })
      const sanitizedAttributes = input.attributes
        ? stripInvalidAttributes({
            definitions: attributeDefinitions,
            attributes: input.attributes
          })
        : undefined

      if (input.userId) {
        if (!input.userHash) {
          return {
            ok: false,
            statusCode: 401,
            error: 'userHash is required when authenticating widget userId'
          } as const
        }

        const hmacSecret = decryptSecret({
          ciphertext: workspace.hmacSecretEncrypted,
          workspaceId: workspaceUuid,
          keyConfig
        })

        const isValidHash = verifyWidgetUserHash({
          hmacSecret,
          externalUserId: input.userId,
          userHash: input.userHash
        })
        if (!isValidHash) {
          return { ok: false, statusCode: 401, error: 'Invalid userHash signature' } as const
        }

        const existingAuthContactId = await findIdentityContactId({
          tx,
          workspaceId: workspaceUuid,
          provider: 'external_id',
          identifier: input.userId
        })
        const existingAnonContactId = input.anonymousToken
          ? await findIdentityContactId({
              tx,
              workspaceId: workspaceUuid,
              provider: 'anonymous_token',
              identifier: anonymousToken
            })
          : null

        if (
          existingAuthContactId &&
          existingAnonContactId &&
          existingAuthContactId !== existingAnonContactId
        ) {
          const mergeOutcome = await mergeContactsTransactional({
            tx,
            workspaceId: workspaceUuid,
            sourceContactId: existingAnonContactId,
            targetContactId: existingAuthContactId,
            updatedFields: {
              name: input.name,
              primaryEmail: input.email,
              locale: input.locale,
              attributes: sanitizedAttributes
            }
          })
          contactId = existingAuthContactId
          if (input.phone) {
            await tx
              .update(contacts)
              .set({ phone: input.phone, updatedAt: now })
              .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
          }
          merged = true
          mergeEvents = mergeOutcome.createdEvents
        } else if (existingAuthContactId) {
          contactId = existingAuthContactId
          const [existingContact] = await tx
            .select()
            .from(contacts)
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
            .limit(1)

          await tx
            .update(contacts)
            .set({
              name: input.name ?? existingContact?.name ?? null,
              primaryEmail: input.email ?? existingContact?.primaryEmail ?? null,
              phone: input.phone ?? existingContact?.phone ?? null,
              locale: input.locale ?? existingContact?.locale ?? 'en',
              attributesJson: {
                ...(existingContact?.attributesJson ?? {}),
                ...(sanitizedAttributes ?? {})
              },
              lastSeenAt: now,
              updatedAt: now
            })
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
        } else if (existingAnonContactId) {
          // Upgrade the anonymous contact in place to an authenticated external_id contact
          contactId = existingAnonContactId
          const [existingContact] = await tx
            .select()
            .from(contacts)
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
            .limit(1)

          await tx
            .update(contacts)
            .set({
              name: input.name ?? existingContact?.name ?? null,
              primaryEmail: input.email ?? existingContact?.primaryEmail ?? null,
              phone: input.phone ?? existingContact?.phone ?? null,
              locale: input.locale ?? existingContact?.locale ?? 'en',
              attributesJson: {
                ...(existingContact?.attributesJson ?? {}),
                ...(sanitizedAttributes ?? {})
              },
              lastSeenAt: now,
              updatedAt: now
            })
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))

          await tx.insert(contactIdentities).values({
            id: generateUuidV7(),
            workspaceId: workspaceUuid,
            contactId,
            provider: 'external_id',
            identifier: input.userId,
            verifiedAt: now
          })
          // Remove any anonymous_token identity once upgraded so unauthenticated tokens cannot
          // impersonate this authenticated contact later.
          await tx
            .delete(contactIdentities)
            .where(
              and(
                eq(contactIdentities.workspaceId, workspaceUuid),
                eq(contactIdentities.contactId, contactId),
                eq(contactIdentities.provider, 'anonymous_token')
              )
            )
        } else {
          contactId = generateUuidV7()
          await tx.insert(contacts).values({
            id: contactId,
            workspaceId: workspaceUuid,
            name: input.name ?? null,
            primaryEmail: input.email ?? null,
            phone: input.phone ?? null,
            locale: input.locale ?? workspace.settingsJson.defaultLocale ?? 'en',
            attributesJson: sanitizedAttributes ?? {},
            firstSeenAt: now,
            lastSeenAt: now
          })
          await tx.insert(contactIdentities).values({
            id: generateUuidV7(),
            workspaceId: workspaceUuid,
            contactId,
            provider: 'external_id',
            identifier: input.userId,
            verifiedAt: now
          })
        }
      } else {
        const existingAnonId = input.anonymousToken
          ? await findIdentityContactId({
              tx,
              workspaceId: workspaceUuid,
              provider: 'anonymous_token',
              identifier: anonymousToken
            })
          : null

        let validAnonContact: { id: string; attributesJson: Record<string, unknown> } | null = null
        if (existingAnonId) {
          const [anonRow] = await tx
            .select({
              id: contacts.id,
              mergedIntoContactId: contacts.mergedIntoContactId,
              attributesJson: contacts.attributesJson
            })
            .from(contacts)
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, existingAnonId)))
            .limit(1)

          const [authIdentity] = await tx
            .select({ id: contactIdentities.id })
            .from(contactIdentities)
            .where(
              and(
                eq(contactIdentities.workspaceId, workspaceUuid),
                eq(contactIdentities.contactId, existingAnonId),
                eq(contactIdentities.provider, 'external_id')
              )
            )
            .limit(1)

          // Never grant an unauthenticated anonymous token access to a merged or authenticated contact
          if (anonRow && !anonRow.mergedIntoContactId && !authIdentity) {
            validAnonContact = {
              id: anonRow.id,
              attributesJson: anonRow.attributesJson ?? {}
            }
          } else {
            anonymousToken = generateUuidV7()
          }
        }

        if (validAnonContact) {
          contactId = validAnonContact.id
          await tx
            .update(contacts)
            .set({
              ...(input.name ? { name: input.name } : {}),
              ...(input.email ? { primaryEmail: input.email } : {}),
              ...(input.phone ? { phone: input.phone } : {}),
              ...(input.locale ? { locale: input.locale } : {}),
              ...(sanitizedAttributes && Object.keys(sanitizedAttributes).length > 0
                ? {
                    attributesJson: {
                      ...validAnonContact.attributesJson,
                      ...sanitizedAttributes
                    }
                  }
                : {}),
              lastSeenAt: now,
              updatedAt: now
            })
            .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
        } else {
          contactId = generateUuidV7()
          await tx.insert(contacts).values({
            id: contactId,
            workspaceId: workspaceUuid,
            name: input.name ?? null,
            primaryEmail: input.email ?? null,
            phone: input.phone ?? null,
            locale: input.locale ?? workspace.settingsJson.defaultLocale ?? 'en',
            attributesJson: sanitizedAttributes ?? {},
            firstSeenAt: now,
            lastSeenAt: now
          })
          await tx.insert(contactIdentities).values({
            id: generateUuidV7(),
            workspaceId: workspaceUuid,
            contactId,
            provider: 'anonymous_token',
            identifier: anonymousToken
          })
        }
      }

      if (input.email) {
        // Record unverified email identity for CRM visibility; never auto-merge on self-reported email.
        await tx
          .insert(contactIdentities)
          .values({
            id: generateUuidV7(),
            workspaceId: workspaceUuid,
            contactId,
            provider: 'email',
            identifier: input.email.toLowerCase(),
            verifiedAt: null
          })
          .onConflictDoNothing()
      }

      const [currentContact] = await tx
        .select({
          name: contacts.name,
          primaryEmail: contacts.primaryEmail,
          phone: contacts.phone
        })
        .from(contacts)
        .where(and(eq(contacts.workspaceId, workspaceUuid), eq(contacts.id, contactId)))
        .limit(1)

      // Load the most recent conversation for this contact so returning/merged visitors see history
      const [latestConv] = await tx
        .select({ id: conversations.id, status: conversations.status })
        .from(conversations)
        .where(
          and(eq(conversations.workspaceId, workspaceUuid), eq(conversations.contactId, contactId))
        )
        .orderBy(desc(conversations.updatedAt))
        .limit(1)

      const updatedConversationSummary =
        latestConv && (input.name || input.email || input.phone)
          ? await loadConversationSummary({
              tx,
              workspaceId: workspaceUuid,
              conversationId: latestConv.id
            })
          : null

      const messageRows = latestConv
        ? await tx
            .select()
            .from(timelineEvents)
            .where(
              and(
                eq(timelineEvents.workspaceId, workspaceUuid),
                eq(timelineEvents.conversationId, latestConv.id),
                eq(timelineEvents.visibility, 'public')
              )
            )
            .orderBy(asc(timelineEvents.seqNum))
        : []

      const [seqRow] = await tx
        .select({ lastSeq: workspaceSequences.lastSeq })
        .from(workspaceSequences)
        .where(eq(workspaceSequences.workspaceId, workspaceUuid))
        .limit(1)

      const sessionToken = signWidgetToken({
        secret: env.BETTER_AUTH_SECRET,
        payload: {
          workspaceId: workspaceUuid,
          contactId,
          anonymousToken
        }
      })

      return {
        ok: true as const,
        mergeEvents,
        updatedConversationSummary,
        data: {
          sessionToken,
          anonymousToken,
          contactId: toPublicId('contact', contactId),
          merged,
          conversationId: latestConv ? toPublicId('conversation', latestConv.id) : null,
          csatUrl:
            latestConv?.status === 'resolved'
              ? (() => {
                  const payload = `${workspaceUuid}.${latestConv.id}.${contactId}`
                  const signature = createHmac('sha256', env.BETTER_AUTH_SECRET)
                    .update(payload)
                    .digest('base64url')
                  return `${env.APP_URL.replace(/\/+$/, '')}/api/v1/csat?token=${encodeURIComponent(`${payload}.${signature}`)}`
                })()
              : null,
          supportOnline: realtimeHub ? realtimeHub.isSupportOnline(workspaceUuid) : false,
          lastSeq: Number(seqRow?.lastSeq ?? 0),
          contact: {
            name: currentContact?.name ?? null,
            email: currentContact?.primaryEmail ?? null,
            phone: currentContact?.phone ?? null
          },
          branding: {
            workspaceName: workspace.name,
            brandColor: workspace.settingsJson.brandColor ?? DEFAULT_BRAND_COLOR,
            defaultLocale: workspace.settingsJson.defaultLocale ?? 'en',
            logoUrl: workspace.logoUrl,
            hidePoweredBy: workspace.whiteLabelHidePoweredBy && allowWhiteLabel,
            hasPublicArticles,
            position:
              workspace.settingsJson.widgetPosition === 'left'
                ? ('left' as const)
                : ('right' as const),
            prechat: workspace.prechatConfigJson
          },
          messages: messageRows.map(toWidgetMessage)
        }
      }
    }
  )

  if (!txOutcome.ok) {
    return txOutcome
  }

  if (realtimeHub && txOutcome.mergeEvents.length > 0) {
    for (const evt of txOutcome.mergeEvents) {
      await realtimeHub.publishTimelineEvent({ workspaceId: workspaceUuid, event: evt })
    }
  }
  if (realtimeHub && txOutcome.updatedConversationSummary) {
    await realtimeHub.publishConversationUpdated({
      workspaceId: workspaceUuid,
      conversation: txOutcome.updatedConversationSummary
    })
  }

  return { ok: true, data: txOutcome.data }
}

export type WidgetSendMessageResult =
  | { ok: true; data: WidgetSendMessageResponse }
  | { ok: false; statusCode: 403 | 404 | 422; error: string }

export async function sendWidgetMessage({
  dbClients,
  realtimeHub,
  jobQueue,
  env,
  workspaceId,
  contactId,
  input
}: {
  dbClients: DbClients
  realtimeHub: RealtimeHub
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  jobQueue?: JobQueue | null | undefined
  workspaceId: string
  contactId: string
  input: WidgetSendMessageBody
}): Promise<WidgetSendMessageResult> {
  const requestedConvUuid = input.conversationId
    ? (safeParsePublicId('conversation', input.conversationId) ??
      (isValidUuid(input.conversationId) ? input.conversationId.toLowerCase() : null))
    : null

  const entitlement = await resolveWorkspaceEntitlement({ dbClients, workspaceId, env })

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [wsRow] = await tx
      .select({ status: workspaces.status })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1)
    if (wsRow?.status !== 'active') return null

    const [contact] = await tx
      .select({
        id: contacts.id,
        name: contacts.name,
        primaryEmail: contacts.primaryEmail,
        blockedAt: contacts.blockedAt
      })
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          eq(contacts.id, contactId),
          isNull(contacts.mergedIntoContactId)
        )
      )
      .limit(1)

    if (!contact) return null

    // Spam-block enforcement at ingestion: blocked contacts cannot create messages or
    // conversations through the widget. The widget session itself stays readable so the
    // visitor is not tipped off with a hard error beyond message rejection.
    if (contact.blockedAt) {
      return { kind: 'blocked' as const }
    }

    const formSubmission = input.interactiveSubmission
    const formSummary = formSubmission
      ? Object.entries(formSubmission.values)
          .map(
            ([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
          )
          .join('\n')
          .slice(0, 2000)
      : ''
    const inboundBody =
      input.bodyMarkdown.trim() ||
      (formSubmission
        ? `Form submitted: ${formSubmission.formId}\n${formSummary}`
        : input.bodyMarkdown)
    const now = new Date()
    let conversationId = requestedConvUuid

    if (conversationId) {
      const [existingConv] = await tx
        .select({ id: conversations.id, status: conversations.status })
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, workspaceId),
            eq(conversations.id, conversationId),
            eq(conversations.contactId, contactId)
          )
        )
        .limit(1)
      if (!existingConv) {
        conversationId = null
      }
    }

    const createdConversation = !conversationId
    if (!conversationId) {
      const quota = await reserveConversationQuota({ tx, entitlement, workspaceId, now })
      if (!quota.allowed) return { kind: 'quota_blocked' as const }
      conversationId = generateUuidV7()
      await tx.insert(conversations).values({
        id: conversationId,
        workspaceId,
        contactId,
        channel: 'widget' satisfies ConversationChannel,
        status: 'open' satisfies ConversationStatus,
        priority: 'normal' satisfies ConversationPriority,
        subject: input.subject ?? (inboundBody.slice(0, 80) || 'Support conversation'),
        lastEventAt: now,
        lastEventPreview: inboundBody.replace(/\s+/g, ' ').trim().slice(0, 140),
        createdAt: now,
        updatedAt: now
      })
    }

    let replyToEventUuid: string | null = null
    if (input.replyToEventId) {
      const candidate =
        safeParsePublicId('event', input.replyToEventId) ??
        (isValidUuid(input.replyToEventId) ? input.replyToEventId.toLowerCase() : null)
      if (candidate) {
        const [quoted] = await tx
          .select({ id: timelineEvents.id })
          .from(timelineEvents)
          .where(
            and(
              eq(timelineEvents.workspaceId, workspaceId),
              eq(timelineEvents.conversationId, conversationId),
              eq(timelineEvents.id, candidate),
              eq(timelineEvents.visibility, 'public')
            )
          )
          .limit(1)
        replyToEventUuid = quoted?.id ?? null
      }
    }

    const eventId = generateUuidV7()
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    // Insert the event first so attachments.timeline_event_id FK is satisfied, then link.
    const contactDisplayName = contact.name ?? contact.primaryEmail ?? 'Visitor'
    const [insertedBase] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId,
        seqNum,
        actorType: 'contact',
        actorId: contactId,
        actorName: contactDisplayName,
        eventType: 'message',
        visibility: 'public',
        bodyMarkdown: inboundBody,
        attachmentsJson: [],
        interactivePayloadJson: formSubmission
          ? {
              kind: 'form_submission',
              formId: formSubmission.formId,
              values: formSubmission.values,
              ...(formSubmission.sourceEventId
                ? { sourceEventId: formSubmission.sourceEventId }
                : {})
            }
          : {},
        replyToEventId: replyToEventUuid,
        deliveryStatus: 'sent',
        channelMetaJson: {
          contactId: toPublicId('contact', contactId),
          ...(createdConversation ? { isConversationCreated: true } : {})
        },
        createdAt: now
      })
      .returning()

    const linkedAttachments = await resolveAndLinkAttachments({
      tx,
      workspaceId,
      conversationId,
      timelineEventId: eventId,
      attachmentIds: input.attachmentIds,
      urlPrefix: '/api/v1/widget/attachments',
      uploader: { type: 'contact', id: contactId }
    })
    const eventPreview = buildAttachmentAwarePreview(inboundBody, linkedAttachments)

    const [inserted] =
      linkedAttachments.length > 0
        ? await tx
            .update(timelineEvents)
            .set({ attachmentsJson: linkedAttachments })
            .where(and(eq(timelineEvents.workspaceId, workspaceId), eq(timelineEvents.id, eventId)))
            .returning()
        : [insertedBase]

    await tx
      .update(conversations)
      .set({
        status: 'open',
        resolvedAt: null,
        lastEventId: eventId,
        lastEventAt: now,
        lastCustomerMessageAt: now,
        lastEventPreview: eventPreview,
        ...(createdConversation && !input.subject && !input.bodyMarkdown.trim()
          ? { subject: eventPreview }
          : {}),
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, conversationId)))

    await tx
      .update(contacts)
      .set({ lastSeenAt: now, updatedAt: now })
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))

    const summary = await loadConversationSummary({ tx, workspaceId, conversationId })
    return inserted && summary ? { conversationId, createdConversation, inserted, summary } : null
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Contact not found' }
  if ('kind' in txResult && txResult.kind === 'blocked') {
    return { ok: false, statusCode: 403, error: 'Contact is blocked' }
  }
  if ('kind' in txResult && txResult.kind === 'quota_blocked') {
    return {
      ok: false,
      statusCode: 422,
      error:
        'This workspace has reached its monthly conversation limit. Please try again next month or contact the business through another channel.'
    }
  }

  const eventDto = mapTimelineEventRow(txResult.inserted)
  await realtimeHub.publishTimelineEvent({ workspaceId, event: eventDto })
  await realtimeHub.publishConversationUpdated({ workspaceId, conversation: txResult.summary })
  if (jobQueue) {
    await jobQueue
      .send(
        aiJobNames.evaluateMonitors,
        { workspaceId, conversationId: txResult.conversationId },
        { singletonKey: `monitors:${txResult.conversationId}` }
      )
      .catch(() => undefined)
    if (
      Array.isArray(txResult.inserted.attachmentsJson) &&
      txResult.inserted.attachmentsJson.some((att) => att.mimeType.startsWith('audio/'))
    ) {
      await jobQueue
        .send(
          aiJobNames.transcribeAttachment,
          { workspaceId, timelineEventId: txResult.inserted.id },
          { singletonKey: `transcribe:${txResult.inserted.id}` }
        )
        .catch(() => undefined)
    }
  }
  if (txResult.createdConversation) {
    await maybeEmitOutOfOfficeReply({
      dbClients,
      realtimeHub,
      workspaceId,
      conversationId: txResult.conversationId
    })
  }

  return {
    ok: true,
    data: {
      conversationId: toPublicId('conversation', txResult.conversationId),
      message: toWidgetMessage(txResult.inserted)
    }
  }
}

export async function listWidgetConversationMessages({
  dbClients,
  workspaceId,
  contactId,
  conversationId
}: {
  dbClients: DbClients
  workspaceId: string
  contactId: string
  conversationId: string
}): Promise<{ messages: WidgetMessageDto[] } | null> {
  return withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [conv] = await tx
      .select({ id: conversations.id, status: conversations.status })
      .from(conversations)
      .where(
        and(
          eq(conversations.workspaceId, workspaceId),
          eq(conversations.id, conversationId),
          eq(conversations.contactId, contactId)
        )
      )
      .limit(1)
    if (!conv) return null

    const rows = await tx
      .select()
      .from(timelineEvents)
      .where(
        and(
          eq(timelineEvents.workspaceId, workspaceId),
          eq(timelineEvents.conversationId, conversationId),
          eq(timelineEvents.visibility, 'public')
        )
      )
      .orderBy(asc(timelineEvents.seqNum))

    return {
      messages: rows.map(toWidgetMessage)
    }
  })
}

export type WidgetConfigResult =
  { ok: true; data: WidgetConfigResponse } | { ok: false; statusCode: 403 | 404; error: string }

/**
 * Lightweight, unauthenticated launcher configuration. The embeddable loader
 * calls this on page load — before any session exists — so the launcher paints
 * the workspace brand color and a localized call-to-action without waiting for
 * the chat bundle or `/widget/init`.
 */
export async function getWidgetConfig({
  dbClients,
  workspaceId,
  locale
}: {
  dbClients: DbClients
  workspaceId: string
  locale?: string | undefined
}): Promise<WidgetConfigResult> {
  const workspaceUuid = await resolveWorkspaceUuid({ dbClients, identifier: workspaceId })
  if (!workspaceUuid) {
    return { ok: false, statusCode: 404, error: 'Workspace not found' }
  }

  const loaded = await withWorkspace(
    { db: dbClients.appDb, workspaceId: workspaceUuid },
    async (tx) => {
      const [row] = await tx
        .select({
          name: workspaces.name,
          status: workspaces.status,
          settingsJson: workspaces.settingsJson,
          logoUrl: workspaces.logoUrl
        })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceUuid))
        .limit(1)
      const [activeTrigger] = row
        ? await tx
            .select({ id: proactiveWidgetTriggers.id })
            .from(proactiveWidgetTriggers)
            .where(
              and(
                eq(proactiveWidgetTriggers.workspaceId, workspaceUuid),
                eq(proactiveWidgetTriggers.enabled, true)
              )
            )
            .limit(1)
        : []
      return { workspace: row ?? null, hasProactiveTriggers: Boolean(activeTrigger) }
    }
  )

  const workspace = loaded.workspace
  if (!workspace) {
    return { ok: false, statusCode: 404, error: 'Workspace not found' }
  }
  if (workspace.status !== 'active') {
    return { ok: false, statusCode: 403, error: 'Workspace is suspended' }
  }

  const defaultLocale = workspace.settingsJson.defaultLocale ?? 'en'
  const launcherText = workspace.settingsJson.launcherText?.trim() || null
  return {
    ok: true,
    data: {
      workspaceName: workspace.name,
      brandColor: workspace.settingsJson.brandColor ?? DEFAULT_BRAND_COLOR,
      defaultLocale,
      logoUrl: workspace.logoUrl,
      launcherText,
      // Visitor locale wins over the workspace default so multilingual sites
      // see a matching label even before the chat bundle resolves full i18n.
      launcherLabel: resolveLauncherLabel(locale ?? defaultLocale),
      position:
        workspace.settingsJson.widgetPosition === 'left' ? ('left' as const) : ('right' as const),
      visibility: normalizeWidgetVisibility(workspace.settingsJson.widgetVisibility),
      hasProactiveTriggers: loaded.hasProactiveTriggers
    }
  }
}
