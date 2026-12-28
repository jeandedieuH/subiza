import { describe, expect, test } from 'bun:test'
import { extractEmailDomain } from '../modules/companies/service'
import {
  stripInvalidAttributes,
  validateAttributesAgainstDefinitions
} from '../modules/contacts/attributes'
import { parseCsvRows, rowsToObjects } from '../modules/contacts/csv-import'
import { ContactModel } from '../modules/contacts/model'
import { buildSegmentWhereClause } from '../modules/contacts/segments'
import { buildIdentifiedContactCondition } from '../modules/contacts/service'

describe('M9 CSV parser (RFC 4180)', () => {
  test('parses simple rows', () => {
    const rows = parseCsvRows('name,email\nAlice,alice@example.com\nBob,bob@example.com')
    expect(rows).toEqual([
      ['name', 'email'],
      ['Alice', 'alice@example.com'],
      ['Bob', 'bob@example.com']
    ])
  })

  test('handles quoted fields with embedded commas, quotes and newlines', () => {
    const rows = parseCsvRows('name,note\n"Doe, Jane","She said ""hi""\nand left"\nSimple,x')
    expect(rows[1]).toEqual(['Doe, Jane', 'She said "hi"\nand left'])
    expect(rows[2]).toEqual(['Simple', 'x'])
  })

  test('handles CRLF line endings and trailing empty lines', () => {
    const rows = parseCsvRows('a,b\r\n1,2\r\n')
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })

  test('rowsToObjects maps headers to values and skips empty rows', () => {
    const objects = rowsToObjects([
      ['name', 'email'],
      ['Alice', 'alice@example.com'],
      ['', ''],
      ['Bob', 'bob@example.com']
    ])
    expect(objects).toHaveLength(2)
    expect(objects[0]).toEqual({ name: 'Alice', email: 'alice@example.com' })
  })

  test('parses a large input quickly (5k rows smoke test)', () => {
    const header = 'name,email\n'
    const body = Array.from({ length: 5000 }, (_, i) => `User ${i},user${i}@example.com`).join('\n')
    const started = Date.now()
    const rows = parseCsvRows(header + body)
    expect(rows).toHaveLength(5001)
    // Parsing must be fast enough that batching never becomes the bottleneck.
    expect(Date.now() - started).toBeLessThan(2000)
  })
})

describe('M9 typed custom attribute validation', () => {
  const definitions = [
    {
      key: 'plan',
      dataType: 'list',
      options: ['free', 'pro'],
      required: false,
      displayName: 'Plan'
    },
    { key: 'seats', dataType: 'number', options: [], required: false, displayName: 'Seats' },
    { key: 'vip', dataType: 'boolean', options: [], required: false, displayName: 'VIP' },
    { key: 'renewal', dataType: 'date', options: [], required: false, displayName: 'Renewal' },
    { key: 'website', dataType: 'link', options: [], required: false, displayName: 'Website' },
    { key: 'notes', dataType: 'text', options: [], required: false, displayName: 'Notes' }
  ]

  test('accepts valid values for every data type', () => {
    const result = validateAttributesAgainstDefinitions({
      definitions,
      attributes: {
        plan: 'pro',
        seats: 5,
        vip: true,
        renewal: '2026-01-15',
        website: 'https://example.com',
        notes: 'hello'
      }
    })
    expect(result.ok).toBe(true)
  })

  test('coerces numeric strings for number attributes (CSV import path)', () => {
    const result = validateAttributesAgainstDefinitions({
      definitions,
      attributes: { seats: '42' }
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.attributes.seats).toBe(42)
  })

  test('rejects invalid list option, non-finite number, bad date, bad link', () => {
    for (const attributes of [
      { plan: 'enterprise' },
      { seats: 'not-a-number' },
      { renewal: '15/01/2026' },
      { website: 'ftp://example.com' },
      { vip: 'yes' }
    ]) {
      const result = validateAttributesAgainstDefinitions({ definitions, attributes })
      expect(result.ok).toBe(false)
    }
  })

  test('boolean coercion accepts the strings true/false but nothing else', () => {
    for (const value of ['true', 'false']) {
      const result = validateAttributesAgainstDefinitions({
        definitions,
        attributes: { vip: value }
      })
      expect(result.ok).toBe(true)
    }
    const bad = validateAttributesAgainstDefinitions({ definitions, attributes: { vip: 1 } })
    expect(bad.ok).toBe(false)
  })

  test('keys without definitions pass through untouched (legacy free-form)', () => {
    const result = validateAttributesAgainstDefinitions({
      definitions,
      attributes: { unknown_key: { nested: true }, plan: 'pro' }
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.attributes.unknown_key).toEqual({ nested: true })
  })

  test('null values clear attributes and always validate', () => {
    const result = validateAttributesAgainstDefinitions({
      definitions,
      attributes: { plan: null }
    })
    expect(result.ok).toBe(true)
  })

  test('lenient mode strips invalid values instead of rejecting the write', () => {
    const stripped = stripInvalidAttributes({
      definitions,
      attributes: {
        plan: 'enterprise', // invalid list option — dropped
        seats: '10', // valid after coercion — kept as number
        unknown_freeform: 'kept',
        vip: true
      }
    })
    expect(stripped.plan).toBeUndefined()
    expect(stripped.seats).toBe(10)
    expect(stripped.unknown_freeform).toBe('kept')
    expect(stripped.vip).toBe(true)
  })
})

describe('M9 company domain matching', () => {
  test('extracts domain from normal emails', () => {
    expect(extractEmailDomain('jane@acme.com')).toBe('acme.com')
    expect(extractEmailDomain('Jane@Sub.Acme.IO')).toBe('sub.acme.io')
  })

  test('returns null for free-mail providers so they never auto-link', () => {
    for (const provider of ['gmail.com', 'yahoo.com', 'outlook.com', 'proton.me', 'icloud.com']) {
      expect(extractEmailDomain(`someone@${provider}`)).toBeNull()
    }
  })

  test('returns null for malformed input', () => {
    expect(extractEmailDomain('not-an-email')).toBeNull()
    expect(extractEmailDomain('')).toBeNull()
    expect(extractEmailDomain(null)).toBeNull()
    expect(extractEmailDomain('a@b')).toBeNull() // no TLD
  })
})

describe('M9 segment filter compilation', () => {
  test('empty filter list produces no where clause', () => {
    expect(buildSegmentWhereClause({ filters: [], scope: 'contact' })).toBeNull()
  })

  test('valid contact fields produce SQL fragments', () => {
    const where = buildSegmentWhereClause({
      filters: [
        { field: 'email', operator: 'contains', value: 'acme.com' },
        { field: 'blocked', operator: 'equals', value: true }
      ],
      scope: 'contact'
    })
    expect(where).not.toBeNull()
  })

  test('invalid fields and operators are skipped, not fatal', () => {
    const where = buildSegmentWhereClause({
      filters: [
        { field: 'password_hash; DROP TABLE contacts;--', operator: 'equals', value: 'x' },
        { field: 'email', operator: 'equals', value: 'a@b.com' }
      ],
      scope: 'contact'
    })
    // The malicious field compiles to nothing; the valid one still applies.
    expect(where).not.toBeNull()
  })

  test('attribute jsonb access compiles for valid keys only', () => {
    const valid = buildSegmentWhereClause({
      filters: [{ field: 'attributes.plan', operator: 'equals', value: 'pro' }],
      scope: 'contact'
    })
    expect(valid).not.toBeNull()

    const injectionAttempt = buildSegmentWhereClause({
      filters: [{ field: "attributes.x') OR '1'='1", operator: 'equals', value: 'y' }],
      scope: 'contact'
    })
    expect(injectionAttempt).toBeNull()
  })

  test('company scope uses company columns', () => {
    const where = buildSegmentWhereClause({
      filters: [{ field: 'domain', operator: 'equals', value: 'acme.com' }],
      scope: 'company'
    })
    expect(where).not.toBeNull()
  })
})

describe('M9 anonymous contact filtering', () => {
  test('listQuery and exportQuery default includeAnonymous to false and accept true', () => {
    expect(ContactModel.listQuery.parse({}).includeAnonymous).toBe(false)
    expect(ContactModel.listQuery.parse({ includeAnonymous: 'false' }).includeAnonymous).toBe(false)
    expect(ContactModel.listQuery.parse({ includeAnonymous: 'true' }).includeAnonymous).toBe(true)
    expect(ContactModel.listQuery.parse({ includeAnonymous: true }).includeAnonymous).toBe(true)

    expect(ContactModel.exportQuery.parse({}).includeAnonymous).toBe(false)
    expect(ContactModel.exportQuery.parse({ includeAnonymous: 'true' }).includeAnonymous).toBe(true)
  })

  test('buildIdentifiedContactCondition produces a non-empty SQL expression', () => {
    const condition = buildIdentifiedContactCondition('01950000-0000-7000-8000-000000000001')
    expect(condition).toBeDefined()
  })
})
