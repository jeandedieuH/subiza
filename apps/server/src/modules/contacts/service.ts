import {
  and,
  auditLogs,
  companies,
  contactIdentities,
  contactNotes,
  contacts,
  conversations,
  customAttributeDefinitions,
  type DbClients,
  type DbTransaction,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  savedSegments,
  sql,
  timelineEvents,
  users,
  withWorkspace
} from '@subiza/db'
import {
  type ContactIdentityProvider,
  type ContactNoteDto,
  type ContactSummaryDto,
  type ConversationSummaryDto,
  type CustomAttributeDefinitionDto,
  generateUuidV7,
  type SavedSegmentDto,
  type SegmentFiltersDto,
  type TimelineEventDto,
  toPublicId
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { RealtimeHub } from '../../libs/realtime-hub'
import { allocateWorkspaceSeq } from '../conversations/sequence'
import { mapTimelineEventRow } from '../conversations/service'
import { queueStandardWebhookEvent } from '../developer/service'
import { canViewConversation, resolveMemberPermissions } from '../workspaces/permissions'
import { requireWorkspaceAccess } from '../workspaces/service'
import { validateAttributesForScope } from './attributes'
import type { ContactDetailResponseDto, ContactListDto } from './model'
import { buildSegmentWhereClause } from './segments'

/* -------------------------------------------------------------------------------- */
/*                              Shared mapping helpers                              */
/* -------------------------------------------------------------------------------- */

type ContactRow = typeof contacts.$inferSelect

function mapContactRow(row: ContactRow, companyName?: string | null): ContactSummaryDto {
  return {
    id: toPublicId('contact', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    companyId: row.companyId ? toPublicId('company', row.companyId) : null,
    companyName: companyName ?? null,
    name: row.name,
    primaryEmail: row.primaryEmail,
    phone: row.phone,
    locale: row.locale,
    timezone: row.timezone,
    avatarUrl: row.avatarUrl ?? null,
    location: row.location ?? null,
    socialProfiles: row.socialProfilesJson ?? {},
    blockedAt: row.blockedAt ? row.blockedAt.toISOString() : null,
    blockedReason: row.blockedReason ?? null,
    attributes: row.attributesJson,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString()
  }
}

function normalizeFlexibleUuidInput(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  // Accepts prefixed public ids (cmp_/usr_/...) by stripping any known prefix shape.
  const prefixed = /^[a-z]+_([0-9a-f-]{36})$/i.exec(trimmed)
  return (prefixed?.[1] ?? trimmed).toLowerCase()
}

/* -------------------------------------------------------------------------------- */
/*                          Transactional contact merging                           */
/* -------------------------------------------------------------------------------- */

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
  // M9 contact notes move along so agent/AI memory history survives the merge.
  await tx.execute(
    sql`update contact_notes set contact_id=${targetContactId} where workspace_id=${workspaceId} and contact_id=${sourceContactId}`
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
      avatarUrl: targetRow.avatarUrl ?? sourceRow.avatarUrl,
      location: targetRow.location ?? sourceRow.location,
      companyId: targetRow.companyId ?? sourceRow.companyId,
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
        bodyMarkdown: `Merged contact ${toPublicId('contact', sourceContactId)} into contact ${toPublicId('contact', targetContactId)}.`,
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

/* -------------------------------------------------------------------------------- */
/*                                 Contact queries                                  */
/* -------------------------------------------------------------------------------- */

/**
 * Matches contacts that have at least one identifying/reachable detail (name,
 * email, phone) or a non-anonymous identity (e.g. authenticated external_id or
 * messaging channel handle). Pure anonymous widget sessions with no contact info
 * are excluded from the CRM directory and CSV exports by default.
 */
export function buildIdentifiedContactCondition(workspaceId: string) {
  return sql`(
    nullif(btrim(${contacts.primaryEmail}), '') is not null
    or nullif(btrim(${contacts.phone}), '') is not null
    or nullif(btrim(${contacts.name}), '') is not null
    or exists (
      select 1
      from ${contactIdentities}
      where ${contactIdentities.workspaceId} = ${workspaceId}
        and ${contactIdentities.contactId} = ${contacts.id}
        and ${contactIdentities.provider} <> 'anonymous_token'
    )
  )`
}

export type ListContactsResult =
  { ok: true; data: ContactListDto } | { ok: false; statusCode: 403 | 404; error: string }

export async function listWorkspaceContacts({
  dbClients,
  workspaceId,
  userId,
  search,
  segmentId,
  companyId,
  blocked,
  includeAnonymous = false,
  limit,
  cursor
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  search?: string | undefined
  segmentId?: string | undefined
  companyId?: string | undefined
  blocked?: boolean | undefined
  includeAnonymous?: boolean | undefined
  limit: number
  cursor?: string | undefined
}): Promise<ListContactsResult> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const conditions = [eq(contacts.workspaceId, workspaceId), isNull(contacts.mergedIntoContactId)]

    if (!includeAnonymous) {
      conditions.push(buildIdentifiedContactCondition(workspaceId))
    }

    const trimmed = search?.trim()
    if (trimmed) {
      const searchClause = or(
        ilike(contacts.name, `%${trimmed}%`),
        ilike(contacts.primaryEmail, `%${trimmed}%`),
        ilike(contacts.phone, `%${trimmed}%`),
        sql`${contacts.id}::text ilike ${`%${trimmed}%`}`
      )
      if (searchClause) conditions.push(searchClause)
    }

    const normalizedCompanyId = normalizeFlexibleUuidInput(companyId)
    if (normalizedCompanyId) {
      conditions.push(eq(contacts.companyId, normalizedCompanyId))
    }

    if (blocked === true) {
      conditions.push(isNotNull(contacts.blockedAt))
    } else if (blocked === false) {
      conditions.push(isNull(contacts.blockedAt))
    }

    // Keyset pagination over last_seen_at keeps large directories fast.
    if (cursor) {
      const cursorDate = new Date(cursor)
      if (!Number.isNaN(cursorDate.getTime())) {
        conditions.push(lt(contacts.lastSeenAt, cursorDate))
      }
    }

    // Segment filters compile into parameterized SQL fragments ANDed with the rest.
    const normalizedSegmentId = normalizeFlexibleUuidInput(segmentId)
    if (normalizedSegmentId) {
      const [segment] = await tx
        .select()
        .from(savedSegments)
        .where(
          and(
            eq(savedSegments.workspaceId, workspaceId),
            eq(savedSegments.id, normalizedSegmentId),
            eq(savedSegments.scope, 'contact')
          )
        )
        .limit(1)
      if (!segment) return { kind: 'segment_not_found' as const }
      const filters = (segment.filtersJson as { filters?: unknown[] })?.filters ?? []
      const segmentWhere = buildSegmentWhereClause({
        filters: filters as Parameters<typeof buildSegmentWhereClause>[0]['filters'],
        scope: 'contact'
      })
      if (segmentWhere) conditions.push(segmentWhere)
    }

    const rows = await tx
      .select({
        contact: contacts,
        companyName: companies.name
      })
      .from(contacts)
      .leftJoin(companies, eq(contacts.companyId, companies.id))
      .where(and(...conditions))
      .orderBy(desc(contacts.lastSeenAt))
      .limit(limit + 1)

    return { kind: 'ok' as const, rows }
  })

  if (result.kind === 'segment_not_found') {
    return { ok: false, statusCode: 404, error: 'Segment not found' }
  }

  const hasMore = result.rows.length > limit
  const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows
  const lastRow = pageRows[pageRows.length - 1]

  return {
    ok: true,
    data: {
      contacts: pageRows.map((row) => mapContactRow(row.contact, row.companyName)),
      nextCursor: hasMore && lastRow ? lastRow.contact.lastSeenAt.toISOString() : null
    }
  }
}

export type GetContactDetailResult =
  { ok: true; data: ContactDetailResponseDto } | { ok: false; statusCode: 403 | 404; error: string }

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
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const result = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select({
        contact: contacts,
        companyName: companies.name
      })
      .from(contacts)
      .leftJoin(companies, eq(contacts.companyId, companies.id))
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)

    if (!row) return null

    const identities = await tx
      .select()
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.contactId, row.contact.id)
        )
      )
      .orderBy(contactIdentities.createdAt)

    return { contact: row.contact, companyName: row.companyName, identities }
  })

  if (!result) return { ok: false, statusCode: 404, error: 'Contact not found' }

  return {
    ok: true,
    data: {
      contact: {
        ...mapContactRow(result.contact, result.companyName),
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

/* -------------------------------------------------------------------------------- */
/*                              Contact CRUD & lifecycle                            */
/* -------------------------------------------------------------------------------- */

type CrmResult<T> = { ok: true; data: T } | { ok: false; statusCode: number; error: string }

async function emitContactWebhook({
  dbClients,
  jobQueue,
  workspaceId,
  eventType,
  contactId
}: {
  dbClients: DbClients
  jobQueue: JobQueue | undefined
  workspaceId: string
  eventType: 'contact.created'
  contactId: string
}) {
  if (!jobQueue) return
  await queueStandardWebhookEvent({
    dbClients,
    jobQueue,
    workspaceId,
    eventType,
    data: {
      contact: {
        id: toPublicId('contact', contactId)
      }
    }
  }).catch(() => {})
}

export async function createContact({
  dbClients,
  jobQueue,
  workspaceId,
  userId,
  input
}: {
  dbClients: DbClients
  jobQueue?: JobQueue | undefined
  workspaceId: string
  userId: string
  input: {
    name?: string | null | undefined
    primaryEmail?: string | null | undefined
    phone?: string | null | undefined
    locale?: string | undefined
    timezone?: string | null | undefined
    avatarUrl?: string | null | undefined
    location?: string | null | undefined
    socialProfiles?: Record<string, string> | undefined
    companyId?: string | null | undefined
    attributes?: Record<string, unknown> | undefined
  }
}): Promise<CrmResult<{ contact: ContactSummaryDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const attributesValidation = await validateAttributesForScope({
      tx,
      workspaceId,
      scope: 'contact',
      attributes: input.attributes ?? {}
    })
    if (!attributesValidation.ok) {
      return { kind: 'invalid' as const, error: attributesValidation.error }
    }

    const normalizedCompanyId = normalizeFlexibleUuidInput(input.companyId)
    if (normalizedCompanyId) {
      const [company] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, normalizedCompanyId)))
        .limit(1)
      if (!company) return { kind: 'invalid' as const, error: 'Company not found in workspace' }
    }

    const id = generateUuidV7()
    const now = new Date()
    const [inserted] = await tx
      .insert(contacts)
      .values({
        id,
        workspaceId,
        companyId: normalizedCompanyId,
        name: input.name ?? null,
        primaryEmail: input.primaryEmail ?? null,
        phone: input.phone ?? null,
        locale: input.locale ?? 'en',
        timezone: input.timezone ?? null,
        avatarUrl: input.avatarUrl ?? null,
        location: input.location ?? null,
        socialProfilesJson: input.socialProfiles ?? {},
        attributesJson: attributesValidation.attributes,
        firstSeenAt: now,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now
      })
      .returning()

    if (!inserted) return { kind: 'invalid' as const, error: 'Failed to create contact' }

    // Email/phone identities power dedup for inbound channels and CSV imports.
    const identityRows: Array<typeof contactIdentities.$inferInsert> = []
    if (input.primaryEmail) {
      identityRows.push({
        id: generateUuidV7(),
        workspaceId,
        contactId: id,
        provider: 'email',
        identifier: input.primaryEmail.toLowerCase(),
        verifiedAt: now
      })
    }
    for (const identity of identityRows) {
      await tx.insert(contactIdentities).values(identity).onConflictDoNothing()
    }

    const [companyRow] = normalizedCompanyId
      ? await tx
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, normalizedCompanyId))
          .limit(1)
      : [null]

    return { kind: 'created' as const, contact: inserted, companyName: companyRow?.name ?? null }
  })

  if (txResult.kind === 'invalid') {
    return { ok: false, statusCode: 400, error: txResult.error }
  }

  await emitContactWebhook({
    dbClients,
    jobQueue,
    workspaceId,
    eventType: 'contact.created',
    contactId: txResult.contact.id
  })

  return {
    ok: true,
    data: { contact: mapContactRow(txResult.contact, txResult.companyName) }
  }
}

export async function updateContact({
  dbClients,
  workspaceId,
  userId,
  contactId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
  input: {
    name?: string | null | undefined
    primaryEmail?: string | null | undefined
    phone?: string | null | undefined
    locale?: string | undefined
    timezone?: string | null | undefined
    avatarUrl?: string | null | undefined
    location?: string | null | undefined
    socialProfiles?: Record<string, string> | undefined
    companyId?: string | null | undefined
    attributes?: Record<string, unknown> | undefined
  }
}): Promise<CrmResult<{ contact: ContactSummaryDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)
    if (!existing) return { kind: 'not_found' as const }

    let mergedAttributes = existing.attributesJson
    if (input.attributes !== undefined) {
      const validation = await validateAttributesForScope({
        tx,
        workspaceId,
        scope: 'contact',
        attributes: input.attributes
      })
      if (!validation.ok) return { kind: 'invalid' as const, error: validation.error }
      // Attribute writes merge into the existing object; null values delete keys.
      const merged: Record<string, unknown> = { ...existing.attributesJson }
      for (const [key, value] of Object.entries(validation.attributes)) {
        if (value === null) delete merged[key]
        else merged[key] = value
      }
      mergedAttributes = merged
    }

    let companyIdValue: string | null | undefined
    if (input.companyId !== undefined) {
      const normalized = normalizeFlexibleUuidInput(input.companyId)
      if (normalized) {
        const [company] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, normalized)))
          .limit(1)
        if (!company) return { kind: 'invalid' as const, error: 'Company not found in workspace' }
        companyIdValue = normalized
      } else {
        companyIdValue = null
      }
    }

    const [updated] = await tx
      .update(contacts)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.primaryEmail !== undefined ? { primaryEmail: input.primaryEmail } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.socialProfiles !== undefined ? { socialProfilesJson: input.socialProfiles } : {}),
        ...(companyIdValue !== undefined ? { companyId: companyIdValue } : {}),
        attributesJson: mergedAttributes,
        updatedAt: new Date()
      })
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .returning()

    if (!updated) return { kind: 'not_found' as const }

    const [companyRow] = updated.companyId
      ? await tx
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, updated.companyId))
          .limit(1)
      : [null]

    return { kind: 'updated' as const, contact: updated, companyName: companyRow?.name ?? null }
  })

  if (txResult.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Contact not found' }
  }
  if (txResult.kind === 'invalid') {
    return { ok: false, statusCode: 400, error: txResult.error }
  }

  return {
    ok: true,
    data: { contact: mapContactRow(txResult.contact, txResult.companyName) }
  }
}

export async function deleteContact({
  dbClients,
  workspaceId,
  userId,
  contactId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
}): Promise<CrmResult<{ ok: true }>> {
  // Hard delete cascades to conversations/timeline events via FK — admin-only by design.
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)
    if (!existing) return false

    await tx
      .delete(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: 'contact.deleted',
      targetType: 'contact',
      targetId: contactId,
      metadataJson: {}
    })
    return true
  })

  if (!deleted) return { ok: false, statusCode: 404, error: 'Contact not found' }
  return { ok: true, data: { ok: true } }
}

export async function setContactBlocked({
  dbClients,
  workspaceId,
  userId,
  contactId,
  blocked,
  reason
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
  blocked: boolean
  reason?: string | undefined
}): Promise<CrmResult<{ contact: ContactSummaryDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [updated] = await tx
      .update(contacts)
      .set({
        blockedAt: blocked ? new Date() : null,
        blockedReason: blocked ? (reason ?? null) : null,
        updatedAt: new Date()
      })
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .returning()
    if (!updated) return null

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: blocked ? 'contact.blocked' : 'contact.unblocked',
      targetType: 'contact',
      targetId: contactId,
      metadataJson: blocked && reason ? { reason } : {}
    })

    const [companyRow] = updated.companyId
      ? await tx
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, updated.companyId))
          .limit(1)
      : [null]

    return { contact: updated, companyName: companyRow?.name ?? null }
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Contact not found' }
  return { ok: true, data: { contact: mapContactRow(txResult.contact, txResult.companyName) } }
}

export async function mergeContactsManual({
  dbClients,
  realtimeHub,
  workspaceId,
  userId,
  sourceContactId,
  targetContactId
}: {
  dbClients: DbClients
  realtimeHub?: RealtimeHub | undefined
  workspaceId: string
  userId: string
  sourceContactId: string
  targetContactId: string
}): Promise<CrmResult<{ mergedConversationIds: string[]; contact: ContactSummaryDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  if (sourceContactId === targetContactId) {
    return { ok: false, statusCode: 400, error: 'Cannot merge a contact into itself' }
  }

  try {
    const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      const outcome = await mergeContactsTransactional({
        tx,
        workspaceId,
        sourceContactId,
        targetContactId
      })

      const [targetRow] = await tx
        .select({
          contact: contacts,
          companyName: companies.name
        })
        .from(contacts)
        .leftJoin(companies, eq(contacts.companyId, companies.id))
        .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, targetContactId)))
        .limit(1)

      await tx.insert(auditLogs).values({
        id: generateUuidV7(),
        workspaceId,
        actorUserId: userId,
        action: 'contact.merged',
        targetType: 'contact',
        targetId: targetContactId,
        metadataJson: {
          sourceContactId: toPublicId('contact', sourceContactId),
          mergedConversationCount: outcome.mergedConversationIds.length
        }
      })

      return { outcome, targetRow }
    })

    if (!txResult.targetRow) {
      return { ok: false, statusCode: 404, error: 'Target contact not found' }
    }

    // Publish merge audit events to subscribed agents in real time.
    if (realtimeHub) {
      for (const event of txResult.outcome.createdEvents) {
        await realtimeHub.publishTimelineEvent({ workspaceId, event })
      }
    }

    return {
      ok: true,
      data: {
        mergedConversationIds: txResult.outcome.mergedConversationIds.map((id) =>
          toPublicId('conversation', id)
        ),
        contact: mapContactRow(txResult.targetRow.contact, txResult.targetRow.companyName)
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Merge failed'
    if (message.includes('must exist')) {
      return { ok: false, statusCode: 404, error: 'Both contacts must exist in this workspace' }
    }
    if (message.includes('already-merged')) {
      return { ok: false, statusCode: 409, error: message }
    }
    throw error
  }
}

/* -------------------------------------------------------------------------------- */
/*                          Contact conversations history                           */
/* -------------------------------------------------------------------------------- */

export async function listContactConversations({
  dbClients,
  workspaceId,
  userId,
  contactId,
  limit = 50
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
  limit?: number
}): Promise<CrmResult<{ conversations: ConversationSummaryDto[] }>> {
  const perms = await resolveMemberPermissions({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer'
  })
  if (!perms || perms.contactsAccess === 'none') {
    return { ok: false, statusCode: 403, error: 'Forbidden' }
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [contact] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)
    if (!contact) return null

    const allRows = await tx
      .select({
        conv: conversations,
        contactName: contacts.name,
        contactEmail: contacts.primaryEmail,
        assigneeName: users.name
      })
      .from(conversations)
      .innerJoin(contacts, eq(conversations.contactId, contacts.id))
      .leftJoin(users, eq(conversations.assigneeId, users.id))
      .where(
        and(eq(conversations.workspaceId, workspaceId), eq(conversations.contactId, contactId))
      )
      .orderBy(desc(conversations.lastEventAt))
      .limit(limit)

    return allRows.filter((row) => canViewConversation(perms, row.conv))
  })

  if (!rows) return { ok: false, statusCode: 404, error: 'Contact not found' }

  return {
    ok: true,
    data: {
      conversations: rows.map((row) => ({
        id: toPublicId('conversation', row.conv.id),
        workspaceId: toPublicId('workspace', row.conv.workspaceId),
        contactId: toPublicId('contact', row.conv.contactId),
        contactName: row.contactName,
        contactEmail: row.contactEmail,
        channel: row.conv.channel as ConversationSummaryDto['channel'],
        status: row.conv.status as ConversationSummaryDto['status'],
        priority: row.conv.priority as ConversationSummaryDto['priority'],
        assigneeId: row.conv.assigneeId ? toPublicId('user', row.conv.assigneeId) : null,
        assigneeName: row.assigneeName ?? null,
        teamId: row.conv.teamId ? toPublicId('team', row.conv.teamId) : null,
        subject: row.conv.subject,
        tags: row.conv.tagsText ?? [],
        snoozedUntil: row.conv.snoozedUntil ? row.conv.snoozedUntil.toISOString() : null,
        lastEventId: row.conv.lastEventId ? toPublicId('event', row.conv.lastEventId) : null,
        lastEventAt: row.conv.lastEventAt ? row.conv.lastEventAt.toISOString() : null,
        lastEventPreview: row.conv.lastEventPreview,
        createdAt: row.conv.createdAt.toISOString(),
        updatedAt: row.conv.updatedAt.toISOString()
      }))
    }
  }
}

/* -------------------------------------------------------------------------------- */
/*                                  Contact notes                                   */
/* -------------------------------------------------------------------------------- */

function mapNoteRow(
  row: typeof contactNotes.$inferSelect,
  authorName?: string | null
): ContactNoteDto {
  return {
    id: toPublicId('contactNote', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    contactId: toPublicId('contact', row.contactId),
    authorUserId: row.authorUserId ? toPublicId('user', row.authorUserId) : null,
    authorName: authorName ?? null,
    source: row.source as ContactNoteDto['source'],
    bodyMarkdown: row.bodyMarkdown,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listContactNotes({
  dbClients,
  workspaceId,
  userId,
  contactId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
}): Promise<CrmResult<{ notes: ContactNoteDto[] }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({
        note: contactNotes,
        authorName: users.name
      })
      .from(contactNotes)
      .leftJoin(users, eq(contactNotes.authorUserId, users.id))
      .where(and(eq(contactNotes.workspaceId, workspaceId), eq(contactNotes.contactId, contactId)))
      .orderBy(desc(contactNotes.createdAt))
      .limit(200)
  )

  return {
    ok: true,
    data: { notes: rows.map((row) => mapNoteRow(row.note, row.authorName)) }
  }
}

export async function createContactNote({
  dbClients,
  workspaceId,
  userId,
  contactId,
  bodyMarkdown,
  source = 'agent'
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
  bodyMarkdown: string
  source?: 'agent' | 'ai_memory' | 'import'
}): Promise<CrmResult<{ note: ContactNoteDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [contact] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, contactId)))
      .limit(1)
    if (!contact) return null

    const [inserted] = await tx
      .insert(contactNotes)
      .values({
        id: generateUuidV7(),
        workspaceId,
        contactId,
        authorUserId: userId,
        source,
        bodyMarkdown
      })
      .returning()
    if (!inserted) return null

    const [author] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)

    return { note: inserted, authorName: author?.name ?? null }
  })

  if (!txResult) return { ok: false, statusCode: 404, error: 'Contact not found' }
  return { ok: true, data: { note: mapNoteRow(txResult.note, txResult.authorName) } }
}

export async function deleteContactNote({
  dbClients,
  workspaceId,
  userId,
  contactId,
  noteId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  contactId: string
  noteId: string
}): Promise<CrmResult<{ ok: true }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const deletedRows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(contactNotes)
      .where(
        and(
          eq(contactNotes.workspaceId, workspaceId),
          eq(contactNotes.contactId, contactId),
          eq(contactNotes.id, noteId)
        )
      )
      .returning({ id: contactNotes.id })
  )

  if (!deletedRows.length) return { ok: false, statusCode: 404, error: 'Note not found' }
  return { ok: true, data: { ok: true } }
}

/* -------------------------------------------------------------------------------- */
/*                            Custom attribute definitions                          */
/* -------------------------------------------------------------------------------- */

function mapAttributeRow(
  row: typeof customAttributeDefinitions.$inferSelect
): CustomAttributeDefinitionDto {
  return {
    id: toPublicId('customAttribute', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    scope: row.scope as CustomAttributeDefinitionDto['scope'],
    key: row.key,
    displayName: row.displayName,
    dataType: row.dataType as CustomAttributeDefinitionDto['dataType'],
    options: row.optionsJson ?? [],
    description: row.description,
    required: row.required,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listCustomAttributes({
  dbClients,
  workspaceId,
  userId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
}): Promise<CrmResult<{ attributes: CustomAttributeDefinitionDto[] }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(customAttributeDefinitions)
      .where(eq(customAttributeDefinitions.workspaceId, workspaceId))
      .orderBy(customAttributeDefinitions.scope, customAttributeDefinitions.key)
  )

  return { ok: true, data: { attributes: rows.map(mapAttributeRow) } }
}

export async function upsertCustomAttribute({
  dbClients,
  workspaceId,
  userId,
  attributeId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  attributeId?: string | undefined
  input: {
    scope: string
    key: string
    displayName: string
    dataType: string
    options: string[]
    description?: string | null | undefined
    required: boolean
  }
}): Promise<CrmResult<{ attribute: CustomAttributeDefinitionDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  // List data type requires at least one option to validate against.
  if (input.dataType === 'list' && input.options.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'List attributes require at least one option'
    }
  }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (attributeId) {
      const [updated] = await tx
        .update(customAttributeDefinitions)
        .set({
          displayName: input.displayName,
          dataType: input.dataType,
          optionsJson: input.options,
          description: input.description ?? null,
          required: input.required,
          updatedAt: new Date()
        })
        .where(
          and(
            eq(customAttributeDefinitions.workspaceId, workspaceId),
            eq(customAttributeDefinitions.id, attributeId)
          )
        )
        .returning()
      return updated ? ({ kind: 'ok', row: updated } as const) : ({ kind: 'not_found' } as const)
    }

    // Key+scope uniqueness is enforced by the unique index; pre-check for a clean error.
    const [conflict] = await tx
      .select({ id: customAttributeDefinitions.id })
      .from(customAttributeDefinitions)
      .where(
        and(
          eq(customAttributeDefinitions.workspaceId, workspaceId),
          eq(customAttributeDefinitions.scope, input.scope),
          eq(customAttributeDefinitions.key, input.key)
        )
      )
      .limit(1)
    if (conflict) return { kind: 'conflict' as const }

    const [inserted] = await tx
      .insert(customAttributeDefinitions)
      .values({
        id: generateUuidV7(),
        workspaceId,
        scope: input.scope,
        key: input.key,
        displayName: input.displayName,
        dataType: input.dataType,
        optionsJson: input.options,
        description: input.description ?? null,
        required: input.required
      })
      .returning()
    return inserted ? ({ kind: 'ok', row: inserted } as const) : ({ kind: 'not_found' } as const)
  })

  if (txResult.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Attribute definition not found' }
  }
  if (txResult.kind === 'conflict') {
    return {
      ok: false,
      statusCode: 409,
      error: `Attribute key "${input.key}" already exists for scope "${input.scope}"`
    }
  }

  return { ok: true, data: { attribute: mapAttributeRow(txResult.row) } }
}

export async function deleteCustomAttribute({
  dbClients,
  workspaceId,
  userId,
  attributeId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  attributeId: string
}): Promise<CrmResult<{ ok: true }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'admin',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const deletedRows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(customAttributeDefinitions)
      .where(
        and(
          eq(customAttributeDefinitions.workspaceId, workspaceId),
          eq(customAttributeDefinitions.id, attributeId)
        )
      )
      .returning({ id: customAttributeDefinitions.id })
  )

  if (!deletedRows.length) return { ok: false, statusCode: 404, error: 'Attribute not found' }
  return { ok: true, data: { ok: true } }
}

/* -------------------------------------------------------------------------------- */
/*                                  Saved segments                                  */
/* -------------------------------------------------------------------------------- */

function mapSegmentRow(row: typeof savedSegments.$inferSelect): SavedSegmentDto {
  return {
    id: toPublicId('savedSegment', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    scope: row.scope as SavedSegmentDto['scope'],
    filters: row.filtersJson as SavedSegmentDto['filters'],
    createdByUserId: row.createdByUserId ? toPublicId('user', row.createdByUserId) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

export async function listSavedSegments({
  dbClients,
  workspaceId,
  userId,
  scope
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  scope?: 'contact' | 'company' | undefined
}): Promise<CrmResult<{ segments: SavedSegmentDto[] }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select()
      .from(savedSegments)
      .where(
        and(
          eq(savedSegments.workspaceId, workspaceId),
          ...(scope ? [eq(savedSegments.scope, scope)] : [])
        )
      )
      .orderBy(savedSegments.name)
  )

  return { ok: true, data: { segments: rows.map(mapSegmentRow) } }
}

export async function upsertSavedSegment({
  dbClients,
  workspaceId,
  userId,
  segmentId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  segmentId?: string | undefined
  input: {
    name: string
    scope: string
    filters: SegmentFiltersDto
  }
}): Promise<CrmResult<{ segment: SavedSegmentDto }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    if (segmentId) {
      const [updated] = await tx
        .update(savedSegments)
        .set({
          name: input.name,
          filtersJson: input.filters,
          updatedAt: new Date()
        })
        .where(and(eq(savedSegments.workspaceId, workspaceId), eq(savedSegments.id, segmentId)))
        .returning()
      return updated ? ({ kind: 'ok', row: updated } as const) : ({ kind: 'not_found' } as const)
    }

    const [conflict] = await tx
      .select({ id: savedSegments.id })
      .from(savedSegments)
      .where(
        and(
          eq(savedSegments.workspaceId, workspaceId),
          eq(savedSegments.scope, input.scope),
          eq(savedSegments.name, input.name)
        )
      )
      .limit(1)
    if (conflict) return { kind: 'conflict' as const }

    const [inserted] = await tx
      .insert(savedSegments)
      .values({
        id: generateUuidV7(),
        workspaceId,
        name: input.name,
        scope: input.scope,
        filtersJson: input.filters,
        createdByUserId: userId
      })
      .returning()
    return inserted ? ({ kind: 'ok', row: inserted } as const) : ({ kind: 'not_found' } as const)
  })

  if (txResult.kind === 'not_found') {
    return { ok: false, statusCode: 404, error: 'Segment not found' }
  }
  if (txResult.kind === 'conflict') {
    return {
      ok: false,
      statusCode: 409,
      error: `A ${input.scope} segment named "${input.name}" already exists`
    }
  }

  return { ok: true, data: { segment: mapSegmentRow(txResult.row) } }
}

export async function deleteSavedSegment({
  dbClients,
  workspaceId,
  userId,
  segmentId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  segmentId: string
}): Promise<CrmResult<{ ok: true }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const deletedRows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .delete(savedSegments)
      .where(and(eq(savedSegments.workspaceId, workspaceId), eq(savedSegments.id, segmentId)))
      .returning({ id: savedSegments.id, createdByUserId: savedSegments.createdByUserId })
  )

  if (!deletedRows.length) return { ok: false, statusCode: 404, error: 'Segment not found' }
  return { ok: true, data: { ok: true } }
}

/* -------------------------------------------------------------------------------- */
/*                                   CSV export                                     */
/* -------------------------------------------------------------------------------- */

function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value)
  // RFC 4180: quote fields containing separators/quotes/newlines, double internal quotes.
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export async function exportContactsCsv({
  dbClients,
  workspaceId,
  userId,
  includeAnonymous = false
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  includeAnonymous?: boolean | undefined
}): Promise<CrmResult<{ csv: string }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent',
    resource: 'contacts',
    accessLevel: 'write'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const exportConditions = [
    eq(contacts.workspaceId, workspaceId),
    isNull(contacts.mergedIntoContactId)
  ]
  if (!includeAnonymous) {
    exportConditions.push(buildIdentifiedContactCondition(workspaceId))
  }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) =>
    tx
      .select({
        contact: contacts,
        companyName: companies.name,
        companyDomain: companies.domain
      })
      .from(contacts)
      .leftJoin(companies, eq(contacts.companyId, companies.id))
      .where(and(...exportConditions))
      .orderBy(desc(contacts.lastSeenAt))
      .limit(50_000)
  )

  const header = [
    'id',
    'name',
    'email',
    'phone',
    'locale',
    'timezone',
    'location',
    'company_name',
    'company_domain',
    'blocked',
    'first_seen_at',
    'last_seen_at',
    'attributes'
  ]
  const lines = [header.join(',')]
  for (const row of rows) {
    lines.push(
      [
        escapeCsvField(toPublicId('contact', row.contact.id)),
        escapeCsvField(row.contact.name),
        escapeCsvField(row.contact.primaryEmail),
        escapeCsvField(row.contact.phone),
        escapeCsvField(row.contact.locale),
        escapeCsvField(row.contact.timezone),
        escapeCsvField(row.contact.location),
        escapeCsvField(row.companyName),
        escapeCsvField(row.companyDomain),
        escapeCsvField(row.contact.blockedAt ? 'true' : 'false'),
        escapeCsvField(row.contact.firstSeenAt.toISOString()),
        escapeCsvField(row.contact.lastSeenAt.toISOString()),
        escapeCsvField(row.contact.attributesJson)
      ].join(',')
    )
  }

  return { ok: true, data: { csv: `${lines.join('\r\n')}\r\n` } }
}
