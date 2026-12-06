import { customAttributeDefinitions, type DbTransaction, eq } from '@subiza/db'
import type { CustomAttributeDataType, CustomAttributeScope } from '@subiza/shared'

export interface AttributeDefinitionRow {
  key: string
  dataType: string
  options: string[]
  required: boolean
  displayName: string
}

export type AttributeValidationResult =
  | { ok: true; attributes: Record<string, unknown> }
  | { ok: false; error: string }

/**
 * Loads the custom attribute definitions for one scope within a workspace.
 * Central helper so REST, widget identify(), workflow writes and CSV import all
 * validate against the exact same definition set. Filtering by scope in JS keeps
 * the query index-friendly (workspace_id leading column) — definition rows per
 * workspace are small by design.
 */
export async function loadAttributeDefinitionsForScope({
  tx,
  workspaceId,
  scope
}: {
  tx: DbTransaction
  workspaceId: string
  scope: CustomAttributeScope
}): Promise<AttributeDefinitionRow[]> {
  const rows = await tx
    .select({
      key: customAttributeDefinitions.key,
      dataType: customAttributeDefinitions.dataType,
      options: customAttributeDefinitions.optionsJson,
      required: customAttributeDefinitions.required,
      displayName: customAttributeDefinitions.displayName,
      scope: customAttributeDefinitions.scope
    })
    .from(customAttributeDefinitions)
    .where(eq(customAttributeDefinitions.workspaceId, workspaceId))
  return rows.filter((row) => row.scope === scope).map(({ scope: _scope, ...rest }) => rest)
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:[tT ].*)?$/

function coerceValue(
  dataType: CustomAttributeDataType,
  value: unknown,
  options: string[]
): { ok: true; value: unknown } | { ok: false; error: string } {
  switch (dataType) {
    case 'text': {
      if (typeof value !== 'string') return { ok: false, error: 'expected a text string' }
      if (value.length > 2000) return { ok: false, error: 'text exceeds 2000 characters' }
      return { ok: true, value }
    }
    case 'number': {
      // Numeric strings are coerced so CSV imports (always strings) validate cleanly.
      const num =
        typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
      if (!Number.isFinite(num)) return { ok: false, error: 'expected a finite number' }
      return { ok: true, value: num }
    }
    case 'date': {
      if (typeof value !== 'string' || !ISO_DATE_REGEX.test(value.trim())) {
        return { ok: false, error: 'expected an ISO date string (YYYY-MM-DD)' }
      }
      const parsed = new Date(value.trim())
      if (Number.isNaN(parsed.getTime())) return { ok: false, error: 'unparseable date value' }
      return { ok: true, value: value.trim() }
    }
    case 'boolean': {
      if (typeof value === 'boolean') return { ok: true, value }
      if (value === 'true') return { ok: true, value: true }
      if (value === 'false') return { ok: true, value: false }
      return { ok: false, error: 'expected a boolean' }
    }
    case 'list': {
      if (typeof value !== 'string') return { ok: false, error: 'expected one of the list options' }
      if (!options.includes(value)) {
        return {
          ok: false,
          error: `expected one of: ${options.join(', ') || '(no options defined)'}`
        }
      }
      return { ok: true, value }
    }
    case 'link': {
      if (typeof value !== 'string') return { ok: false, error: 'expected a URL string' }
      try {
        const url = new URL(value)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          return { ok: false, error: 'link must use http(s)' }
        }
      } catch {
        return { ok: false, error: 'invalid URL' }
      }
      return { ok: true, value }
    }
    default:
      return { ok: false, error: `unknown data type ${String(dataType)}` }
  }
}

/**
 * Validates an attribute payload against the workspace's typed custom attribute
 * definitions for the scope. Keys without a definition pass through untouched so
 * legacy free-form widget identify() attributes keep working; keys that DO have a
 * definition must satisfy the declared type or the whole write is rejected.
 */
export function validateAttributesAgainstDefinitions({
  definitions,
  attributes
}: {
  definitions: AttributeDefinitionRow[]
  attributes: Record<string, unknown>
}): AttributeValidationResult {
  if (!Object.keys(attributes).length) return { ok: true, attributes }
  const byKey = new Map(definitions.map((d) => [d.key, d]))
  const validated: Record<string, unknown> = { ...attributes }

  for (const [key, value] of Object.entries(attributes)) {
    const definition = byKey.get(key)
    if (!definition) continue
    if (value === null) {
      // null clears an attribute — always allowed, even for required keys on partial updates.
      validated[key] = null
      continue
    }
    const result = coerceValue(
      definition.dataType as CustomAttributeDataType,
      value,
      definition.options
    )
    if (!result.ok) {
      return {
        ok: false,
        error: `Invalid value for attribute "${key}" (${definition.displayName}): ${result.error}`
      }
    }
    validated[key] = result.value
  }

  return { ok: true, attributes: validated }
}

export async function validateAttributesForScope({
  tx,
  workspaceId,
  scope,
  attributes
}: {
  tx: DbTransaction
  workspaceId: string
  scope: CustomAttributeScope
  attributes: Record<string, unknown>
}): Promise<AttributeValidationResult> {
  const definitions = await loadAttributeDefinitionsForScope({ tx, workspaceId, scope })
  return validateAttributesAgainstDefinitions({ definitions, attributes })
}

/**
 * Lenient variant for ingestion-critical paths (widget identify/bootstrap): invalid
 * values are dropped instead of rejecting the write, since a malformed attribute must
 * never block a customer conversation. Invalid keys are also dropped when a definition
 * exists and coercion fails; unknown keys pass through untouched.
 */
export function stripInvalidAttributes({
  definitions,
  attributes
}: {
  definitions: AttributeDefinitionRow[]
  attributes: Record<string, unknown>
}): Record<string, unknown> {
  if (!Object.keys(attributes).length) return {}
  const byKey = new Map(definitions.map((d) => [d.key, d]))
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(attributes)) {
    const definition = byKey.get(key)
    if (!definition) {
      result[key] = value
      continue
    }
    if (value === null) {
      result[key] = null
      continue
    }
    const coerced = coerceValue(
      definition.dataType as CustomAttributeDataType,
      value,
      definition.options
    )
    if (coerced.ok) result[key] = coerced.value
  }
  return result
}
