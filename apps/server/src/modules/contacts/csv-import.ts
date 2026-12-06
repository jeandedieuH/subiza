import {
  and,
  companies,
  contactIdentities,
  contactImportJobs,
  contacts,
  type DbClients,
  type DbTransaction,
  eq,
  sql,
  withWorkspace
} from '@subiza/db'
import { type CsvColumnMapping, generateUuidV7 } from '@subiza/shared'
import type { JobQueue } from '../../libs/job-queue'
import type { StorageDriver } from '../../libs/storage'
import { requireWorkspaceAccess } from '../workspaces/service'
import { validateAttributesForScope } from './attributes'

export const contactsJobNames = {
  csvImport: 'contacts.csv-import'
} as const

/* -------------------------------------------------------------------------------- */
/*                            RFC 4180 CSV parsing                                  */
/* -------------------------------------------------------------------------------- */

/**
 * Memory-efficient iterative CSV parser following RFC 4180:
 * quoted fields, doubled-quote escapes, CRLF/LF row endings, embedded newlines.
 * Returns rows as arrays of string cells.
 */
export function parseCsvRows(input: string): string[][] {
  const rows: string[][] = []
  let field = ''
  let row: string[] = []
  let inQuotes = false
  let i = 0

  // Strip a BOM if present so the first header cell is clean.
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input

  while (i < text.length) {
    const char = text[i]

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      field += char
      i += 1
      continue
    }

    if (char === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (char === ',') {
      row.push(field)
      field = ''
      i += 1
      continue
    }
    if (char === '\r') {
      // Consume CRLF or lone CR as a row terminator.
      row.push(field)
      field = ''
      rows.push(row)
      row = []
      i += text[i + 1] === '\n' ? 2 : 1
      continue
    }
    if (char === '\n') {
      row.push(field)
      field = ''
      rows.push(row)
      row = []
      i += 1
      continue
    }
    field += char
    i += 1
  }

  // Trailing field/row when the file doesn't end with a newline.
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  // Drop trailing fully-empty rows.
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0))
}

export function rowsToObjects(rows: string[][]): Array<Record<string, string>> {
  if (rows.length < 2) return []
  const header = rows[0]?.map((h) => h.trim()) ?? []
  const objects: Array<Record<string, string>> = []
  for (const cells of rows.slice(1)) {
    // Blank lines in the input must not count as skipped imports downstream.
    if (cells.every((cell) => !cell.trim())) continue
    const record: Record<string, string> = {}
    header.forEach((key, idx) => {
      if (key) record[key] = cells[idx] ?? ''
    })
    objects.push(record)
  }
  return objects
}

/* -------------------------------------------------------------------------------- */
/*                              Import job processing                               */
/* -------------------------------------------------------------------------------- */

interface ImportCounters {
  processedRows: number
  createdCount: number
  updatedCount: number
  skippedCount: number
  errorCount: number
  errors: Array<{ row: number; message: string }>
}

const MAX_TRACKED_ERRORS = 100

function recordError(counters: ImportCounters, row: number, message: string) {
  counters.errorCount += 1
  if (counters.errors.length < MAX_TRACKED_ERRORS) {
    counters.errors.push({ row, message })
  }
}

async function findExistingContactId({
  tx,
  workspaceId,
  email,
  phone,
  externalId
}: {
  tx: DbTransaction
  workspaceId: string
  email: string | null
  phone: string | null
  externalId: string | null
}): Promise<string | null> {
  // Deduplication precedence: external_id identity > email > phone.
  if (externalId) {
    const [identity] = await tx
      .select({ contactId: contactIdentities.contactId })
      .from(contactIdentities)
      .where(
        and(
          eq(contactIdentities.workspaceId, workspaceId),
          eq(contactIdentities.provider, 'external_id'),
          eq(contactIdentities.identifier, externalId)
        )
      )
      .limit(1)
    if (identity) return identity.contactId
  }

  if (email) {
    const [byEmail] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(
          eq(contacts.workspaceId, workspaceId),
          sql`lower(${contacts.primaryEmail}) = ${email.toLowerCase()}`
        )
      )
      .limit(1)
    if (byEmail) return byEmail.id
  }

  if (phone) {
    const [byPhone] = await tx
      .select({ id: contacts.id })
      .from(contacts)
      .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.phone, phone)))
      .limit(1)
    if (byPhone) return byPhone.id
  }

  return null
}

/**
 * Processes a previously-uploaded CSV import job through pg-boss. Rows are handled
 * in batches inside short transactions so a 5,000-row import never blocks HTTP and
 * partial progress survives restarts (rows dedupe by email/phone/external_id).
 */
export async function processContactCsvImport({
  dbClients,
  storageDriver,
  workspaceId,
  jobId
}: {
  dbClients: DbClients
  storageDriver: StorageDriver
  workspaceId: string
  jobId: string
}): Promise<void> {
  const storageKey = `contact-imports/${workspaceId}/${jobId}.csv`

  const job = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(contactImportJobs)
      .where(and(eq(contactImportJobs.workspaceId, workspaceId), eq(contactImportJobs.id, jobId)))
      .limit(1)
    return row ?? null
  })
  if (!job || job.status === 'completed' || job.status === 'failed') return

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx
      .update(contactImportJobs)
      .set({ status: 'processing' })
      .where(eq(contactImportJobs.id, jobId))
  })

  const counters: ImportCounters = {
    processedRows: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    errorCount: 0,
    errors: []
  }

  try {
    const object = await storageDriver.getObject(storageKey)
    if (!object) throw new Error('Staged CSV file is missing from object storage')
    const csvText = new TextDecoder().decode(object.bytes)
    const rows = rowsToObjects(parseCsvRows(csvText))
    const mapping = job.columnMappingJson as unknown as CsvColumnMapping

    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(contactImportJobs)
        .set({ totalRows: rows.length })
        .where(eq(contactImportJobs.id, jobId))
    })

    const BATCH_SIZE = 100
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const batch = rows.slice(start, start + BATCH_SIZE)

      await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
        for (let batchIndex = 0; batchIndex < batch.length; batchIndex += 1) {
          const rowNumber = start + batchIndex + 2 // +1 for 1-indexing, +1 for the header row
          const record = batch[batchIndex]
          if (!record) continue
          counters.processedRows += 1

          try {
            const pick = (column: string | null | undefined): string | null => {
              if (!column) return null
              const value = record[column]?.trim()
              return value ? value : null
            }

            const email = pick(mapping.email)?.toLowerCase() ?? null
            const phone = pick(mapping.phone)
            const externalId = pick(mapping.externalId)
            const name = pick(mapping.name)
            const companyName = pick(mapping.companyName)
            const companyDomain = pick(mapping.companyDomain)?.toLowerCase() ?? null
            const locale = pick(mapping.locale) ?? 'en'
            const timezone = pick(mapping.timezone)
            const location = pick(mapping.location)

            if (!email && !phone && !externalId && !name) {
              counters.skippedCount += 1
              continue
            }

            // Custom attribute columns are validated against typed definitions
            // with the exact same rules as REST/widget writes.
            const rawAttributes: Record<string, unknown> = {}
            if (mapping.attributes) {
              for (const [attributeKey, column] of Object.entries(mapping.attributes)) {
                const value = pick(column)
                if (value !== null) rawAttributes[attributeKey] = value
              }
            }
            const attributesValidation = await validateAttributesForScope({
              tx,
              workspaceId,
              scope: 'contact',
              attributes: rawAttributes
            })
            if (!attributesValidation.ok) {
              recordError(counters, rowNumber, attributesValidation.error)
              continue
            }

            // Resolve-or-create the company when the row carries company data.
            let companyId: string | null = null
            if (companyDomain || companyName) {
              const companyLookup = companyDomain
                ? await tx
                    .select({ id: companies.id })
                    .from(companies)
                    .where(
                      and(
                        eq(companies.workspaceId, workspaceId),
                        sql`lower(${companies.domain}) = ${companyDomain}`
                      )
                    )
                    .limit(1)
                : await tx
                    .select({ id: companies.id })
                    .from(companies)
                    .where(
                      and(
                        eq(companies.workspaceId, workspaceId),
                        sql`lower(${companies.name}) = ${(companyName ?? '').toLowerCase()}`
                      )
                    )
                    .limit(1)

              if (companyLookup[0]) {
                companyId = companyLookup[0].id
              } else if (companyName || companyDomain) {
                const newCompanyId = generateUuidV7()
                const [createdCompany] = await tx
                  .insert(companies)
                  .values({
                    id: newCompanyId,
                    workspaceId,
                    name: companyName ?? companyDomain ?? 'Unknown',
                    domain: companyDomain
                  })
                  .onConflictDoNothing()
                  .returning({ id: companies.id })
                companyId = createdCompany?.id ?? null
                if (!companyId) {
                  const [existing] = await tx
                    .select({ id: companies.id })
                    .from(companies)
                    .where(
                      and(
                        eq(companies.workspaceId, workspaceId),
                        sql`lower(${companies.domain}) = ${companyDomain ?? ''}`
                      )
                    )
                    .limit(1)
                  companyId = existing?.id ?? null
                }
              }
            }

            const existingContactId = await findExistingContactId({
              tx,
              workspaceId,
              email,
              phone,
              externalId
            })

            const now = new Date()
            if (existingContactId) {
              const [existing] = await tx
                .select()
                .from(contacts)
                .where(
                  and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, existingContactId))
                )
                .limit(1)
              if (!existing) {
                counters.skippedCount += 1
                continue
              }

              await tx
                .update(contacts)
                .set({
                  name: name ?? existing.name,
                  primaryEmail: email ?? existing.primaryEmail,
                  phone: phone ?? existing.phone,
                  timezone: timezone ?? existing.timezone,
                  location: location ?? existing.location,
                  companyId: companyId ?? existing.companyId,
                  attributesJson: {
                    ...existing.attributesJson,
                    ...attributesValidation.attributes
                  },
                  updatedAt: now
                })
                .where(and(eq(contacts.workspaceId, workspaceId), eq(contacts.id, existing.id)))
              counters.updatedCount += 1
            } else {
              const contactId = generateUuidV7()
              await tx.insert(contacts).values({
                id: contactId,
                workspaceId,
                companyId,
                name,
                primaryEmail: email,
                phone,
                locale,
                timezone,
                location,
                attributesJson: attributesValidation.attributes,
                firstSeenAt: now,
                lastSeenAt: now,
                createdAt: now,
                updatedAt: now
              })

              if (email) {
                await tx
                  .insert(contactIdentities)
                  .values({
                    id: generateUuidV7(),
                    workspaceId,
                    contactId,
                    provider: 'email',
                    identifier: email,
                    verifiedAt: null
                  })
                  .onConflictDoNothing()
              }
              if (externalId) {
                await tx
                  .insert(contactIdentities)
                  .values({
                    id: generateUuidV7(),
                    workspaceId,
                    contactId,
                    provider: 'external_id',
                    identifier: externalId,
                    verifiedAt: null
                  })
                  .onConflictDoNothing()
              }
              counters.createdCount += 1
            }
          } catch (rowError) {
            recordError(
              counters,
              rowNumber,
              rowError instanceof Error ? rowError.message : 'Unknown row error'
            )
          }
        }

        // Persist batch progress so long imports are observable mid-flight.
        await tx
          .update(contactImportJobs)
          .set({
            processedRows: counters.processedRows,
            createdCount: counters.createdCount,
            updatedCount: counters.updatedCount,
            skippedCount: counters.skippedCount,
            errorCount: counters.errorCount,
            errorsJson: counters.errors
          })
          .where(eq(contactImportJobs.id, jobId))
      })
    }

    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(contactImportJobs)
        .set({
          status: 'completed',
          processedRows: counters.processedRows,
          createdCount: counters.createdCount,
          updatedCount: counters.updatedCount,
          skippedCount: counters.skippedCount,
          errorCount: counters.errorCount,
          errorsJson: counters.errors,
          completedAt: new Date()
        })
        .where(eq(contactImportJobs.id, jobId))
    })
  } catch (error) {
    await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
      await tx
        .update(contactImportJobs)
        .set({
          status: 'failed',
          errorsJson: [
            ...counters.errors,
            { row: 0, message: error instanceof Error ? error.message : 'Import failed' }
          ],
          errorCount: counters.errorCount + 1,
          completedAt: new Date()
        })
        .where(eq(contactImportJobs.id, jobId))
    })
  } finally {
    // Best-effort cleanup of the staged CSV blob.
    await storageDriver.deleteObject(storageKey).catch(() => {})
  }
}

export async function getContactImportJobStatus({
  dbClients,
  workspaceId,
  userId,
  jobId
}: {
  dbClients: DbClients
  workspaceId: string
  userId: string
  jobId: string
}): Promise<
  | {
      ok: true
      data: {
        job: {
          id: string
          status: string
          totalRows: number
          processedRows: number
          createdCount: number
          updatedCount: number
          skippedCount: number
          errorCount: number
          errors: Array<{ row: number; message: string }>
          createdAt: string
          completedAt: string | null
        }
      }
    }
  | { ok: false; statusCode: 403 | 404; error: string }
> {
  const access = await requireWorkspaceAccess({
    db: dbClients.appDb,
    workspaceId,
    userId,
    requiredRole: 'agent'
  })
  if (!access) return { ok: false, statusCode: 403, error: 'Forbidden' }

  const job = await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    const [row] = await tx
      .select()
      .from(contactImportJobs)
      .where(and(eq(contactImportJobs.workspaceId, workspaceId), eq(contactImportJobs.id, jobId)))
      .limit(1)
    return row ?? null
  })
  if (!job) return { ok: false, statusCode: 404, error: 'Import job not found' }

  return {
    ok: true,
    data: {
      job: {
        id: job.id,
        status: job.status,
        totalRows: job.totalRows,
        processedRows: job.processedRows,
        createdCount: job.createdCount,
        updatedCount: job.updatedCount,
        skippedCount: job.skippedCount,
        errorCount: job.errorCount,
        errors: job.errorsJson,
        createdAt: job.createdAt.toISOString(),
        completedAt: job.completedAt ? job.completedAt.toISOString() : null
      }
    }
  }
}

export type QueueCsvImportResult =
  | { ok: true; jobId: string }
  | { ok: false; statusCode: number; error: string }

export async function queueContactCsvImport({
  dbClients,
  jobQueue,
  storageDriver,
  workspaceId,
  userId,
  csvText,
  mapping
}: {
  dbClients: DbClients
  jobQueue: JobQueue
  storageDriver: StorageDriver
  workspaceId: string
  userId: string
  csvText: string
  mapping: CsvColumnMapping
}): Promise<QueueCsvImportResult> {
  const rows = parseCsvRows(csvText)
  if (rows.length < 2) {
    return {
      ok: false,
      statusCode: 400,
      error: 'CSV must contain a header row and at least one data row'
    }
  }

  const jobId = generateUuidV7()
  const storageKey = `contact-imports/${workspaceId}/${jobId}.csv`
  await storageDriver.putObject({
    key: storageKey,
    bytes: new TextEncoder().encode(csvText),
    contentType: 'text/csv'
  })

  await withWorkspace({ db: dbClients.appDb, workspaceId }, async (tx) => {
    await tx.insert(contactImportJobs).values({
      id: jobId,
      workspaceId,
      status: 'pending',
      totalRows: rows.length - 1,
      columnMappingJson: mapping as Record<string, unknown>,
      createdByUserId: userId
    })
  })

  await jobQueue.send(
    contactsJobNames.csvImport,
    { workspaceId, jobId },
    { singletonKey: `contacts-csv-import:${jobId}` }
  )

  return { ok: true, jobId }
}
