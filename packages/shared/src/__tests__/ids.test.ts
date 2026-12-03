import { describe, expect, test } from 'bun:test'
import {
  generateUuidV7,
  hasMinimumRole,
  parsePublicId,
  safeParsePublicId,
  toPublicId
} from '../index'

describe('@subiza/shared ids & roles', () => {
  test('generates valid UUIDv7 identifiers and roundtrips typed public IDs', () => {
    const id1 = generateUuidV7()
    const id2 = generateUuidV7()

    expect(id1).toMatch(/^[0-9a-f-]{36}$/i)
    expect(id2 >= id1).toBe(true)

    const publicId = toPublicId('workspace', id1)
    expect(publicId.startsWith('ws_')).toBe(true)
    expect(parsePublicId('workspace', publicId)).toBe(id1.toLowerCase())
    expect(safeParsePublicId('conversation', publicId)).toBeNull()
  })

  test('enforces role hierarchy correctly', () => {
    expect(hasMinimumRole({ role: 'owner', required: 'admin' })).toBe(true)
    expect(hasMinimumRole({ role: 'admin', required: 'agent' })).toBe(true)
    expect(hasMinimumRole({ role: 'agent', required: 'admin' })).toBe(false)
    expect(hasMinimumRole({ role: 'viewer', required: 'agent' })).toBe(false)
  })
})
