import { describe, expect, test } from 'bun:test'
import {
  generateUuidV7,
  hasMinimumRole,
  parseEnv,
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

  test('validates environment config with Zod', () => {
    const valid = parseEnv({
      DATABASE_URL: 'postgres://subiza_app:pass@localhost:5432/subiza',
      SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      BETTER_AUTH_SECRET: 'super-secret-value-at-least-32-characters-long'
    })
    expect(valid.PORT).toBe(3000)
    expect(valid.AUTO_MIGRATE).toBe(true)

    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://localhost/db',
        SUBIZA_ENCRYPTION_KEY: 'too-short',
        BETTER_AUTH_SECRET: 'short'
      })
    ).toThrow()
  })
})
