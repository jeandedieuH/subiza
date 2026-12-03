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
import { type ContactIdentityProvider, generateUuidV7, toPublicId } from '@subiza/shared'
import { allocateWorkspaceSeq } from '../conversations/sequence'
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
}: MergeContactsInput): Promise<{ mergedConversationIds: string[] }> {
  if (sourceContactId === targetContactId) {
    return { mergedConversationIds: [] }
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

  // Re-point conversations from anonymous source contact to canonical target contact
  const movedConversations = await tx
    .update(conversations)
    .set({
      contactId: targetContactId,
      updatedAt: new Date()
    })
    .where(
      and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, sourceContactId))
    )
    .returning({ id: conversations.id })

  // Re-point non-conflicting identities, deleting duplicates that target already owns
  const targetIdentities = await tx
    .select({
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

  const targetIdentityKeys = new Set(targetIdentities.map((i) => `${i.provider}:${i.identifier}`))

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
    if (targetIdentityKeys.has(key)) {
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
  for (const moved of movedConversations) {
    const seqNum = await allocateWorkspaceSeq({ tx, workspaceId })
    const eventId = generateUuidV7()
    const now = new Date()
    await tx.insert(timelineEvents).values({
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

    await tx
      .update(conversations)
      .set({
        lastEventId: eventId,
        lastEventAt: now,
        updatedAt: now
      })
      .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.id, moved.id)))
  }

  return { mergedConversationIds: movedConversations.map((c) => c.id) }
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
