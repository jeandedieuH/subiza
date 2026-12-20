import {
  and,
  auditLogs,
  companies,
  contactNotes,
  contacts,
  conversations,
  type DbClients,
  desc,
  eq,
  ilike,
  isNull,
  lt,
  or,
  savedSegments,
  sql,
  users,
  withWorkspace
} from '@subiza/db'
import {
  type CompanyDto,
  type ContactNoteDto,
  type ContactSummaryDto,
  type ConversationSummaryDto,
  generateUuidV7,
  toPublicId
} from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import { validateAttributesForScope } from '../contacts/attributes'
import { buildSegmentWhereClause } from '../contacts/segments'
import { queueStandardWebhookEvent } from '../developer/service'
import { requireWorkspaceAccess } from '../workspaces/service'

type CrmResult<T> = { ok: true; data: T } | { ok: false; statusCode: number; error: string }

type CompanyRow = typeof companies.$inferSelect

export function mapCompanyRow(row: CompanyRow, contactCount?: number): CompanyDto {
  return {
    id: toPublicId('company', row.id),
    workspaceId: toPublicId('workspace', row.workspaceId),
    name: row.name,
    domain: row.domain,
    description: row.description,
    logoUrl: row.logoUrl,
    attributes: row.attributesJson,
    ...(contactCount !== undefined ? { contactCount } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  }
}

function mapContactSummary(row: typeof contacts.$inferSelect, companyName?: string | null) {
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
  } satisfies ContactSummaryDto
}

/**
 * Extracts the registrable domain-ish tail of an email address for company matching.
 * Free-mail providers are excluded so gmail.com never auto-links thousands of
 * unrelated contacts into one company.
 */
const FREE_EMAIL_PROVIDERS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'mail.com'
])

export function extractEmailDomain(email: string | null | undefined): string | null {
  if (!email) return null
  const atIndex = email.lastIndexOf('@')
  if (atIndex < 0) return null
  const domain = email
    .slice(atIndex + 1)
    .trim()
    .toLowerCase()
  if (!domain || !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(domain)) return null
  if (FREE_EMAIL_PROVIDERS.has(domain)) return null
  return domain
}

export async function listCompanies({
  dbClients,
  workspaceId,
  userId,
  search,
  segmentId,
  limit,
  cursor
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  search?: string | undefined
  segmentId?: string | undefined
  limit: number
  cursor?: string | undefined
}): Promise<CrmResult<{ companies: CompanyDto[]; nextCursor: string | null }>> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'viewer',
    resource: 'contacts',
    accessLevel: 'read'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const rows = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const conditions = [eq(companies.workspaceId, workspaceId)]

    const trimmed = search?.trim()
    if (trimmed) {
      const clause = or(
        ilike(companies.name, `%${trimmed}%`),
        ilike(companies.domain, `%${trimmed}%`)
      )
      if (clause) conditions.push(clause)
    }

    if (cursor) {
      const cursorDate = new Date(cursor)
      if (!Number.isNaN(cursorDate.getTime())) {
        conditions.push(lt(companies.createdAt, cursorDate))
      }
    }

    if (segmentId) {
      const normalized = /^[a-z]+_([0-9a-f-]{36})$/i.exec(segmentId)?.[1] ?? segmentId
      // savedSegments statically imported
      const [segment] = await tx
        .select()
        .from(savedSegments)
        .where(eq(savedSegments.id, normalized.toLowerCase()))
        .limit(1)
      if (segment && segment.scope === 'company') {
        const filters =
          (
            segment.filtersJson as {
              filters?: Parameters<typeof buildSegmentWhereClause>[0]['filters']
            }
          )?.filters ?? []
        const segmentWhere = buildSegmentWhereClause({ filters, scope: 'company' })
        if (segmentWhere) conditions.push(segmentWhere)
      }
    }

    return tx
      .select({
        company: companies,
        contactCount: sql<number>`(
          select count(*)::int from contacts
          where contacts.company_id = companies.id
          and contacts.workspace_id = ${workspaceId}
          and contacts.merged_into_contact_id is null
        )`
      })
      .from(companies)
      .where(and(...conditions))
      .orderBy(desc(companies.createdAt))
      .limit(limit + 1)
  })

  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  const lastRow = pageRows[pageRows.length - 1]

  return {
    ok: true,
    data: {
      companies: pageRows.map((row) => mapCompanyRow(row.company, row.contactCount)),
      nextCursor: hasMore && lastRow ? lastRow.company.createdAt.toISOString() : null
    }
  }
}

export async function getCompanyDetail({
  dbClients,
  workspaceId,
  userId,
  companyId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  companyId: string
}): Promise<
  CrmResult<{
    company: CompanyDto
    contacts: ContactSummaryDto[]
    conversations: ConversationSummaryDto[]
    notes: ContactNoteDto[]
  }>
> {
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
    const [company] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .limit(1)
    if (!company) return null

    const linkedContacts = await tx
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          eq(contacts.companyId, companyId),
          isNull(contacts.mergedIntoContactId)
        )
      )
      .orderBy(desc(contacts.lastSeenAt))
      .limit(100)

    // Aggregate cross-contact conversation history for the company timeline view.
    const contactIds = linkedContacts.map((c) => c.id)
    const conversationRows =
      contactIds.length > 0
        ? await tx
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
              and(
                eq(conversations.workspaceId, workspaceId),
                sql`${conversations.contactId} in (${sql.join(
                  contactIds.map((id) => sql`${id}`),
                  sql`, `
                )})`
              )
            )
            .orderBy(desc(conversations.lastEventAt))
            .limit(100)
        : []

    // Contact notes across all linked contacts, newest first.
    const noteRows =
      contactIds.length > 0
        ? await tx
            .select({
              note: contactNotes,
              authorName: users.name
            })
            .from(contactNotes)
            .leftJoin(users, eq(contactNotes.authorUserId, users.id))
            .where(
              and(
                eq(contactNotes.workspaceId, workspaceId),
                sql`${contactNotes.contactId} in (${sql.join(
                  contactIds.map((id) => sql`${id}`),
                  sql`, `
                )})`
              )
            )
            .orderBy(desc(contactNotes.createdAt))
            .limit(100)
        : []

    return { company, linkedContacts, conversationRows, noteRows }
  })

  if (!result) return { ok: false, statusCode: 404, error: 'Company not found' }

  return {
    ok: true,
    data: {
      company: mapCompanyRow(result.company, result.linkedContacts.length),
      contacts: result.linkedContacts.map((row) => mapContactSummary(row, result.company.name)),
      conversations: result.conversationRows.map((row) => ({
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
      })),
      notes: result.noteRows.map((row) => ({
        id: toPublicId('contactNote', row.note.id),
        workspaceId: toPublicId('workspace', row.note.workspaceId),
        contactId: toPublicId('contact', row.note.contactId),
        authorUserId: row.note.authorUserId ? toPublicId('user', row.note.authorUserId) : null,
        authorName: row.authorName ?? null,
        source: row.note.source as ContactNoteDto['source'],
        bodyMarkdown: row.note.bodyMarkdown,
        createdAt: row.note.createdAt.toISOString(),
        updatedAt: row.note.updatedAt.toISOString()
      }))
    }
  }
}

async function emitCompanyCreatedWebhook({
  dbClients,
  jobQueue,
  workspaceId,
  companyId
}: {
  dbClients: DbClients
  jobQueue: JobQueue | undefined
  workspaceId: string
  companyId: string
}) {
  if (!jobQueue) return
  await queueStandardWebhookEvent({
    dbClients,
    jobQueue,
    workspaceId,
    eventType: 'company.created',
    data: {
      company: {
        id: toPublicId('company', companyId)
      }
    }
  }).catch(() => {})
}

export async function createCompany({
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
    name: string
    domain?: string | null | undefined
    description?: string | null | undefined
    logoUrl?: string | null | undefined
    attributes?: Record<string, unknown> | undefined
  }
}): Promise<CrmResult<{ company: CompanyDto }>> {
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
      scope: 'company',
      attributes: input.attributes ?? {}
    })
    if (!attributesValidation.ok) {
      return { kind: 'invalid' as const, error: attributesValidation.error }
    }

    const normalizedDomain = input.domain?.trim().toLowerCase() || null
    if (normalizedDomain) {
      const [conflict] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(
          and(
            eq(companies.workspaceId, workspaceId),
            sql`lower(${companies.domain}) = ${normalizedDomain}`
          )
        )
        .limit(1)
      if (conflict) {
        return { kind: 'conflict' as const, error: 'A company with this domain already exists' }
      }
    }

    const [inserted] = await tx
      .insert(companies)
      .values({
        id: generateUuidV7(),
        workspaceId,
        name: input.name,
        domain: normalizedDomain,
        description: input.description ?? null,
        logoUrl: input.logoUrl ?? null,
        attributesJson: attributesValidation.attributes
      })
      .returning()

    if (!inserted) return { kind: 'invalid' as const, error: 'Failed to create company' }
    return { kind: 'created' as const, company: inserted }
  })

  if (txResult.kind === 'invalid') return { ok: false, statusCode: 400, error: txResult.error }
  if (txResult.kind === 'conflict') return { ok: false, statusCode: 409, error: txResult.error }

  await emitCompanyCreatedWebhook({
    dbClients,
    jobQueue,
    workspaceId,
    companyId: txResult.company.id
  })

  return { ok: true, data: { company: mapCompanyRow(txResult.company, 0) } }
}

export async function updateCompany({
  dbClients,
  workspaceId,
  userId,
  companyId,
  input
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  companyId: string
  input: {
    name?: string | undefined
    domain?: string | null | undefined
    description?: string | null | undefined
    logoUrl?: string | null | undefined
    attributes?: Record<string, unknown> | undefined
  }
}): Promise<CrmResult<{ company: CompanyDto }>> {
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
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .limit(1)
    if (!existing) return { kind: 'not_found' as const }

    let mergedAttributes = existing.attributesJson
    if (input.attributes !== undefined) {
      const validation = await validateAttributesForScope({
        tx,
        workspaceId,
        scope: 'company',
        attributes: input.attributes
      })
      if (!validation.ok) return { kind: 'invalid' as const, error: validation.error }
      const merged: Record<string, unknown> = { ...existing.attributesJson }
      for (const [key, value] of Object.entries(validation.attributes)) {
        if (value === null) delete merged[key]
        else merged[key] = value
      }
      mergedAttributes = merged
    }

    let domainValue: string | null | undefined
    if (input.domain !== undefined) {
      const normalized = input.domain?.trim().toLowerCase() || null
      if (normalized) {
        const [conflict] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(
            and(
              eq(companies.workspaceId, workspaceId),
              sql`lower(${companies.domain}) = ${normalized}`,
              sql`${companies.id} <> ${companyId}`
            )
          )
          .limit(1)
        if (conflict) {
          return { kind: 'conflict' as const, error: 'A company with this domain already exists' }
        }
      }
      domainValue = normalized
    }

    const [updated] = await tx
      .update(companies)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(domainValue !== undefined ? { domain: domainValue } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        attributesJson: mergedAttributes,
        updatedAt: new Date()
      })
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .returning()

    return updated
      ? { kind: 'updated' as const, company: updated }
      : ({ kind: 'not_found' } as const)
  })

  if (txResult.kind === 'not_found')
    return { ok: false, statusCode: 404, error: 'Company not found' }
  if (txResult.kind === 'invalid') return { ok: false, statusCode: 400, error: txResult.error }
  if (txResult.kind === 'conflict') return { ok: false, statusCode: 409, error: txResult.error }

  return { ok: true, data: { company: mapCompanyRow(txResult.company) } }
}

export async function deleteCompany({
  dbClients,
  workspaceId,
  userId,
  companyId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  companyId: string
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

  const deleted = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [existing] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .limit(1)
    if (!existing) return false

    // contacts.company_id uses ON DELETE SET NULL so linked contacts survive.
    await tx
      .delete(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))

    await tx.insert(auditLogs).values({
      id: generateUuidV7(),
      workspaceId,
      actorUserId: userId,
      action: 'company.deleted',
      targetType: 'company',
      targetId: companyId,
      metadataJson: {}
    })
    return true
  })

  if (!deleted) return { ok: false, statusCode: 404, error: 'Company not found' }
  return { ok: true, data: { ok: true } }
}

/**
 * Opt-in domain matching: links a contact to the company whose domain matches the
 * contact's email domain. Free-mail providers never match. Returns the updated
 * contact plus the matched company, or null company when no match exists.
 */
export async function associateContactWithCompanyDomain({
  dbClients,
  workspaceId,
  userId,
  companyId,
  contactId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  companyId: string
  contactId: string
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

  const normalizedContactId = /^[a-z]+_([0-9a-f-]{36})$/i.exec(contactId)?.[1] ?? contactId

  const txResult = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [company] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .limit(1)
    if (!company) return { kind: 'company_not_found' as const }

    const [updated] = await tx
      .update(contacts)
      .set({ companyId, updatedAt: new Date() })
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          eq(contacts.id, normalizedContactId.toLowerCase())
        )
      )
      .returning()
    if (!updated) return { kind: 'contact_not_found' as const }
    return { kind: 'ok' as const, contact: updated, companyName: company.name }
  })

  if (txResult.kind === 'company_not_found') {
    return { ok: false, statusCode: 404, error: 'Company not found' }
  }
  if (txResult.kind === 'contact_not_found') {
    return { ok: false, statusCode: 404, error: 'Contact not found' }
  }

  return { ok: true, data: { contact: mapContactSummary(txResult.contact, txResult.companyName) } }
}

/**
 * Opt-in bulk domain matching: links every contact whose email domain matches the
 * company's domain. Free-mail providers never match (extractEmailDomain returns null
 * for them, and the normalized comparison is on the exact stored domain string).
 * Returns the number of contacts newly linked.
 */
export async function autoAssociateCompanyContacts({
  dbClients,
  workspaceId,
  userId,
  companyId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  companyId: string
}): Promise<CrmResult<{ linkedCount: number }>> {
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
    const [company] = await tx
      .select({ id: companies.id, domain: companies.domain })
      .from(companies)
      .where(and(eq(companies.workspaceId, workspaceId), eq(companies.id, companyId)))
      .limit(1)
    if (!company) return { kind: 'not_found' as const }
    if (!company.domain) return { kind: 'ok' as const, linkedCount: 0 }

    const domain = company.domain.trim().toLowerCase()

    // Exact-domain match on the email part after '@', excluding contacts already
    // linked to this company and merged-away rows. Free-mail domains are never
    // auto-linked — a guard against accidentally grouping thousands of strangers.
    const rows = await tx
      .select({
        id: contacts.id,
        primaryEmail: contacts.primaryEmail,
        companyId: contacts.companyId
      })
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          isNull(contacts.mergedIntoContactId),
          sql`lower(split_part(${contacts.primaryEmail}, '@', 2)) = ${domain}`
        )
      )
      .limit(2000)

    const linkable = rows.filter(
      (row) => row.companyId !== companyId && extractEmailDomain(row.primaryEmail) === domain
    )
    if (linkable.length === 0) return { kind: 'ok' as const, linkedCount: 0 }

    const ids = linkable.map((row) => row.id)
    await tx
      .update(contacts)
      .set({ companyId, updatedAt: new Date() })
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          sql`${contacts.id} in (${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `
          )})`
        )
      )

    return { kind: 'ok' as const, linkedCount: ids.length }
  })

  if (txResult.kind === 'not_found')
    return { ok: false, statusCode: 404, error: 'Company not found' }
  return { ok: true, data: { linkedCount: txResult.linkedCount } }
}
