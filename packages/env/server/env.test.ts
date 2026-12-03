import { describe, expect, test } from 'bun:test'
import { parseEnv } from './index'

const validBase = {
  DATABASE_URL: 'postgres://subiza_app:pass@localhost:5432/subiza',
  SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  BETTER_AUTH_SECRET: 'super-secret-value-at-least-32-characters-long'
}

describe('@subiza/env server', () => {
  test('validates environment config and applies defaults', () => {
    const valid = parseEnv(validBase)
    expect(valid.PORT).toBe(3001)
    expect(valid.AUTO_MIGRATE).toBe(true)
    expect(valid.NODE_ENV).toBe('development')
  })

  test('coerces boolean-ish string flags', () => {
    const env = parseEnv({ ...validBase, AUTO_MIGRATE: 'false', SMTP_SECURE: '1' })
    expect(env.AUTO_MIGRATE).toBe(false)
    expect(env.SMTP_SECURE).toBe(true)
  })

  test('treats empty strings as unset so defaults apply', () => {
    const env = parseEnv({ ...validBase, SMTP_HOST: '', PORT: '' })
    expect(env.SMTP_HOST).toBeUndefined()
    expect(env.PORT).toBe(3001)
  })

  test('throws on invalid required configuration', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgres://localhost/db',
        SUBIZA_ENCRYPTION_KEY: 'too-short',
        BETTER_AUTH_SECRET: 'short'
      })
    ).toThrow()
  })
})
