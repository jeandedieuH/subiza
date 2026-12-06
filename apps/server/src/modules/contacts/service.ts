import {
  and,
  contactIdentities,
  contacts,
  conversations,
  type DbClients,
  type DbTransaction,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  timelineEvents,
  withWorkspace
} from '@subiza/db'
import {
  type ContactIdentityProvider,
  generateUuidV7,
  type TimelineEventDto,
  toPublicId
} from '@subiza/shared'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { mapTimelineEventRow } from '../conversations/service'
import { requireWorkspaceAccess } from '../workspaces/service'
import type { ContactDetailResponseDto, ContactListDto } from './model'

export interface MergeContactsInput {
  tx: DbTransaction
  workspaceId: string
  sourceContactId: string
  targetContactId: string
  updatedFields?: {
    name?: string | undefined
    primaryEmail?: string | undefined
    locale?: string | undefined
    attributes?: Record<string, unknown> | undefined
  }
}

/**
 * Transactionally merges an anonymous contact into an authenticated canonical contact.
 * Locks both rows in deterministic UUID order to prevent deadlocks under concurrent requests.
 */
export async function mergeContactsTransactional({
  tx,
  workspaceId,
  sourceContactId,
  targetContactId,
  updatedFields
}: MergeContactsInput): Promise<{
  mergedConversationIds: string[]
  createdEvents: TimelineEventDto[]
}> {
  if (sourceContactId === targetContactId) {
    return { mergedConversationIds: [], createdEvents: [] }
  }

  // Deterministic UUID sort guarantees consistent row lock acquisition order.
  const orderedIds =
    sourceContactId < targetContactId
      ? [sourceContactId, targetContactId]
      : [targetContactId, sourceContactId]

  const lockedRows = await tx
    .select()
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, orderedIds)))
    .orderBy(contacts.id)
    .for('update')

  const sourceRow = lockedRows.find((r) => r.id === sourceContactId)
  const targetRow = lockedRows.find((r) => r.id === targetContactId)
  if (!sourceRow || !targetRow) {
    throw new Error('Both source and target contacts must exist within workspace for merge')
  }
  if (targetRow.mergedIntoContactId !== null) {
    throw new Error('Cannot merge into an already-merged contact')
  }

  // Pre-allocate workspace sequence numbers BEFORE locking/updating conversations so
  // lock acquisition matches workspace_sequences -> conversations order across all writers.
  const sourceConversationRows = await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, sourceContactId))
    )
    .orderBy(conversations.id)

  const preallocatedSeqs: number[] = []
  for (let i = 0; i < sourceConversationRows.length; i += 1) {
    preallocatedSeqs.push(await allocateWorkspaceSeq({ tx, workspaceId }))
  }

  // Re-point conversations from anonymous source contact to canonical target contact
  const movedConversations =
    sourceConversationRows.length > 0
      ? await tx
          .update(conversations)
          .set({
            contactId: targetContactId,
            updatedAt: new Date()
          })
          .where(
            and(
              eq(conversations.workspaceId, workspaceId),
              inArray(
                conversations.id,
                sourceConversationRows.map((c) => c.id)
              )
            )
          )
          .returning({ id: conversations.id })
      : []

  // Re-point non-conflicting non-anonymous identities; remove anonymous_token identities so
  // unauthenticated tokens can never regain access to an authenticated contact.
  const targetIdentities = await tx
    .select({
      id: contactIdentities.id,
      provider: contactIdentities.provider,
      identifier: contactIdentities.identifier
    })
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.workspaceId, workspaceId),
        eq(contactIdentities.contactId, targetContactId)
      )
    )

  for (const targetIdentity of targetIdentities) {
    if (targetIdentity.provider === 'anonymous_token') {
      await tx.delete(contactIdentities).where(eq(contactIdentities.id, targetIdentity.id))
    }
  }

  const targetIdentityKeys = new Set(
    targetIdentities
      .filter((i) => i.provider !== 'anonymous_token')
      .map((i) => `${i.provider}:${i.identifier}`)
  )

  const sourceIdentities = await tx
    .select()
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.workspaceId, workspaceId),
        eq(contactIdentities.contactId, sourceContactId)
      )
    )

  for (const identity of sourceIdentities) {
    const key = `${identity.provider}:${identity.identifier}`
    if (identity.provider === 'anonymous_token' || targetIdentityKeys.has(key)) {
      await tx.delete(contactIdentities).where(eq(contactIdentities.id, identity.id))
    } else {
      await tx
        .update(contactIdentities)
        .set({ contactId: targetContactId })
        .where(eq(contactIdentities.id, identity.id))
    }
  }

  // M6 contact-owned records must follow the surviving contact identity as well.
  await tx.execute(
    sql`update csat_ratings set contact_id=${targetContactId} where workspace_id=${workspaceId} and contact_id=${sourceContactId}`
  )
  await tx.execute(
    sql`update mobile_devices set contact_id=${targetContactId} where workspace_id=${workspaceId} and contact_id=${sourceContactId}`
  )
  await tx.execute(
    sql`update gdpr_requests set contact_id=${targetContactId} where workspace_id=${workspaceId} and contact_id=${sourceContactId}`
  )

  // Merge non-conflicting attributes (target values win, updatedFields override both)
  const mergedAttributes: Record<string, unknown> = {
    ...sourceRow.attributesJson,
    ...targetRow.attributesJson,
    ...(updatedFields?.attributes ?? {})
  }

  await tx
    .update(contacts)
    .set({
      name: updatedFields?.name ?? targetRow.name ?? sourceRow.name,
      primaryEmail: updatedFields?.primaryEmail ?? targetRow.primaryEmail ?? sourceRow.primaryEmail,
      phone: targetRow.phone ?? sourceRow.phone,
      locale: updatedFields?.locale ?? targetRow.locale ?? sourceRow.locale,
      timezone: targetRow.timezone ?? sourceRow.timezone,
      attributesJson: mergedAttributes,
      firstSeenAt: new Date(
        Math.min(sourceRow.firstSeenAt.getTime(), targetRow.firstSeenAt.getTime())
      ),
      lastSeenAt: new Date(),
      updatedAt: new Date()
    })
    .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, targetContactId)))

  // Mark deprecated anonymous contact as merged
  await tx
    .update(contacts)
    .set({
      mergedIntoContactId: targetContactId,
      updatedAt: new Date()
    })
    .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, sourceContactId)))

  // Emit an internal system audit timeline event on each migrated conversation
  const createdEvents: TimelineEventDto[] = []
  for (let i = 0; i < movedConversations.length; i += 1) {
    const moved = movedConversations[i]
    if (!moved) continue
    const seqNum = preallocatedSeqs[i] ?? (await allocateWorkspaceSeq({ tx, workspaceId }))
    const eventId = generateUuidV7()
    const now = new Date()
    const [inserted] = await tx
      .insert(timelineEvents)
      .values({
        id: eventId,
        workspaceId,
        conversationId: moved.id,
        seqNum,
        actorType: 'system',
        actorId: null,
        actorName: 'System',
        eventType: 'status_change',
        visibility: 'internal',
        bodyMarkdown: `Merged anonymous contact ${toPublicId('contact', sourceContactId)} into authenticated contact ${toPublicId('contact', targetContactId)}.`,
        channelMetaJson: {
          action: 'contact_merged',
          sourceContactId: toPublicId('contact', sourceContactId),
          targetContactId: toPublicId('contact', targetContactId)
        },
        createdAt: now
      })
      .returning()

    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, moved.id)))

    if (inserted) {
      createdEvents.push(mapTimelineEventRow(inserted))
    }
  }

  return { mergedConversationIds: movedConversations.map((c) => c.id), createdEvents }
}

export type ListContactsResult =
  | { ok: true; data: ContactListDto }
  | { ok: false; statusCode: 403; error: string }

export async function listWorkspaceContacts({
  dbClients,
  workspaceId,
  userId,
  search,
  limit
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  search?: string | undefined
  limit: number
}): Promise<ListContactsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const trimmed = search?.trim()
    const baseFilter = and(
      eq(contacts.workspaceId, workspaceId),
      isNull(contacts.mergedIntoContactId)
    )
    const whereClause = trimmed
      ? and(
          baseFilter,
          or(
            ilike(contacts.name, `%${trimmed}%`),
            ilike(contacts.primaryEmail, `%${trimmed}%`),
            sql`${contacts.id}::text ilike ${`%${trimmed}%`}`
          )
        )
      : baseFilter

    return tx
      .select()
      .from(contacts)
      .where(whereClause)
      .orderBy(desc(contacts.lastSeenAt))
      .limit(limit)
  })

  return {
    ok: true,
    data: {
      contacts: rows.map((row) => ({
        id: toPublicId('contact', row.id),
        workspaceId: toPublicId('workspace', row.workspaceId),
        name: row.name,
        primaryEmail: row.primaryEmail,
        phone: row.phone,
        locale: row.locale,
        timezone: row.timezone,
        attributes: row.attributesJson,
        firstSeenAt: row.firstSeenAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString()
      }))
    }
  }
}

export type GetContactDetailResult =
  | { ok: true; data: ContactDetailResponseDto }
  | { ok: false; statusCode: 403 | 404; error: string }

export async function getWorkspaceContactDetail({
  dbClients,
  workspaceId,
  userId,
  contactId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
}): Promise<GetContactDetailResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [contact] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)

    if (!contact) return null

    const identities = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.contactId, contact.id)
        )
      )
      .orderBy(contactIdentities.createdAt)

    return { contact, identities }
  })

  if (!result) return { ok: false, statusCode: 404, error: 'Contact not found' }

  return {
    ok: true,
    data: {
      contact: {
        id: toPublicId('contact', result.contact.id),
        workspaceId: toPublicId('workspace', result.contact.workspaceId),
        name: result.contact.name,
        primaryEmail: result.contact.primaryEmail,
        phone: result.contact.phone,
        locale: result.contact.locale,
        timezone: result.contact.timezone,
        attributes: result.contact.attributesJson,
        firstSeenAt: result.contact.firstSeenAt.toISOString(),
        lastSeenAt: result.contact.lastSeenAt.toISOString(),
        identities: result.identities.map((identity) => ({
          id: identity.id,
          provider: identity.provider as ContactIdentityProvider,
          identifier: identity.identifier,
          verifiedAt: identity.verifiedAt ? identity.verifiedAt.toISOString() : null,
          createdAt: identity.createdAt.toISOString()
        }))
      }
    }
  }
}
