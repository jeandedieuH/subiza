import { companies, contacts, type SQL, type SQLWrapper, sql } from '@subiza/db'
import type { SegmentFilter } from '@subiza/shared'

/**
 * Translates saved-segment filter ASTs into parameterized Drizzle WHERE fragments.
 * Only allow-listed standard columns plus `attributes.<key>` jsonb access are
 * permitted — every user value is bound as a parameter so the AST can never
 * inject SQL, and unknown fields/operators compile to nothing (skipped).
 */

type FilterValue = SegmentFilter['value']

function buildInList(values: string[]): SQL {
  return sql.join(
    values.map((v) => sql`${v}`),
    sql`, `
  )
}

function buildComparison({
  accessor,
  operator,
  value,
  numericCast
}: {
  accessor: SQL
  operator: SegmentFilter['operator']
  value: FilterValue
  numericCast: boolean
}): SQL | null {
  switch (operator) {
    case 'exists':
      return sql`${accessor} is not null`
    case 'not_exists':
      return sql`${accessor} is null`
    case 'equals': {
      if (value === null || value === undefined) return sql`${accessor} is null`
      if (typeof value === 'boolean') return sql`${accessor} = ${value ? 'true' : 'false'}`
      return sql`${accessor} = ${String(value)}`
    }
    case 'not_equals': {
      if (value === null || value === undefined) return sql`${accessor} is not null`
      if (typeof value === 'boolean') {
        return sql`${accessor} <> ${value ? 'true' : 'false'}`
      }
      return sql`(${accessor} is null or ${accessor} <> ${String(value)})`
    }
    case 'contains': {
      if (typeof value !== 'string') return null
      return sql`${accessor} ilike ${`%${value}%`}`
    }
    case 'not_contains': {
      if (typeof value !== 'string') return null
      return sql`(${accessor} is null or ${accessor} not ilike ${`%${value}%`})`
    }
    case 'in': {
      if (!Array.isArray(value) || value.length === 0) return null
      return sql`${accessor} in (${buildInList(value)})`
    }
    case 'not_in': {
      if (!Array.isArray(value) || value.length === 0) return null
      return sql`(${accessor} is null or ${accessor} not in (${buildInList(value)}))`
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (value === null || value === undefined) return null
      const operatorSql =
        operator === 'gt'
          ? sql`>`
          : operator === 'gte'
            ? sql`>=`
            : operator === 'lt'
              ? sql`<`
              : sql`<=`
      if (numericCast) {
        const numeric = typeof value === 'number' ? value : Number(value)
        if (!Number.isFinite(numeric)) return null
        // jsonb ->> yields text; cast for numeric comparison.
        return sql`(${accessor})::numeric ${operatorSql} ${numeric}`
      }
      // ISO dates / timestamps compare correctly as text.
      return sql`${accessor} ${operatorSql} ${String(value)}`
    }
    default:
      return null
  }
}

const CONTACT_COLUMNS: Record<string, SQLWrapper> = {
  name: contacts.name,
  primary_email: contacts.primaryEmail,
  email: contacts.primaryEmail,
  phone: contacts.phone,
  locale: contacts.locale,
  timezone: contacts.timezone,
  location: contacts.location,
  company_id: contacts.companyId,
  created_at: contacts.createdAt,
  first_seen_at: contacts.firstSeenAt,
  last_seen_at: contacts.lastSeenAt
}

const COMPANY_COLUMNS: Record<string, SQLWrapper> = {
  name: companies.name,
  domain: companies.domain,
  description: companies.description,
  created_at: companies.createdAt
}

const ATTRIBUTE_KEY_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/

function translateFilter({
  filter,
  scope
}: {
  filter: SegmentFilter
  scope: 'contact' | 'company'
}): SQL | null {
  const field = filter.field.trim()

  // jsonb custom attribute access: attributes.<key>
  const attributeMatch = /^attributes\.([a-zA-Z][a-zA-Z0-9_]{0,63})$/.exec(field)
  if (attributeMatch) {
    const key = attributeMatch[1]
    if (!key || !ATTRIBUTE_KEY_REGEX.test(key)) return null
    const accessor =
      scope === 'contact'
        ? sql`contacts.attributes_json ->> ${key}`
        : sql`companies.attributes_json ->> ${key}`
    const numericCast = ['gt', 'gte', 'lt', 'lte'].includes(filter.operator)
    return buildComparison({
      accessor,
      operator: filter.operator,
      value: filter.value,
      numericCast
    })
  }

  // Special boolean computed column: blocked (contact scope only)
  if (scope === 'contact' && field === 'blocked') {
    if (filter.operator !== 'equals') return null
    const truthy = filter.value === true || filter.value === 'true'
    return truthy ? sql`contacts.blocked_at is not null` : sql`contacts.blocked_at is null`
  }

  const columns = scope === 'contact' ? CONTACT_COLUMNS : COMPANY_COLUMNS
  const column = columns[field]
  if (!column) return null

  const accessor = sql`${column}::text`
  return buildComparison({
    accessor,
    operator: filter.operator,
    value: filter.value,
    numericCast: false
  })
}

/**
 * Compiles a list of segment filters into a single ANDed SQL fragment, or null
 * when the AST is empty. Invalid filter entries are skipped rather than failing
 * the whole query so one stale filter never breaks a workspace's directory.
 */
export function buildSegmentWhereClause({
  filters,
  scope
}: {
  filters: SegmentFilter[]
  scope: 'contact' | 'company'
}): SQL | null {
  const fragments: SQL[] = []
  for (const filter of filters) {
    const fragment = translateFilter({ filter, scope })
    if (fragment) fragments.push(fragment)
  }
  if (!fragments.length) return null
  if (fragments.length === 1) return fragments[0] ?? null
  return sql.join(
    fragments.map((f) => sql`(${f})`),
    sql` and `
  )
}
