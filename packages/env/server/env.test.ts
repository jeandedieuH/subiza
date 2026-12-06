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
    expect(valid.MAIL_DRIVER).toBe('smtp')
  })

  test('coerces boolean-ish string flags', () => {
    const env = parseEnv({ ...validBase, AUTO_MIGRATE: 'false', SMTP_SECURE: '1' })
    expect(env.AUTO_MIGRATE).toBe(false)
    expect(env.SMTP_SECURE).toBe(true)
  })

  test('treats empty strings as unset so defaults apply', () => {
    const env = parseEnv({
      ...validBase,
      SMTP_HOST: '',
      PORT: '',
      EMAILIT_API_KEY: '',
      RESEND_API_KEY: ''
    })
    expect(env.SMTP_HOST).toBeUndefined()
    expect(env.EMAILIT_API_KEY).toBeUndefined()
    expect(env.RESEND_API_KEY).toBeUndefined()
    expect(env.PORT).toBe(3001)
  })

  test('parses mail driver and provider api keys', () => {
    const env = parseEnv({
      ...validBase,
      MAIL_DRIVER: 'resend',
      EMAILIT_API_KEY: 'em_test_key',
      RESEND_API_KEY: 're_test_key'
    })
    expect(env.MAIL_DRIVER).toBe('resend')
    expect(env.EMAILIT_API_KEY).toBe('em_test_key')
    expect(env.RESEND_API_KEY).toBe('re_test_key')
  })

  test('throws on invalid MAIL_DRIVER values', () => {
    expect(() => parseEnv({ ...validBase, MAIL_DRIVER: 'emailit' })).toThrow()
    expect(() => parseEnv({ ...validBase, MAIL_DRIVER: 'invalid' })).toThrow()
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

  test('rejects invalid boolean flags, incomplete S3/OAuth config, and malformed previous keys', () => {
    expect(() => parseEnv({ ...validBase, AUTO_MIGRATE: 'yes' })).toThrow()
    expect(() => parseEnv({ ...validBase, STORAGE_DRIVER: 's3' })).toThrow()
    expect(() => parseEnv({ ...validBase, GOOGLE_CLIENT_ID: 'only-id' })).toThrow()
    expect(() => parseEnv({ ...validBase, SUBIZA_ENCRYPTION_KEYS_PREVIOUS: 'badkey' })).toThrow()

    const rotated = parseEnv({
      ...validBase,
      SUBIZA_ENCRYPTION_KEY: `v2:${validBase.SUBIZA_ENCRYPTION_KEY}`,
      SUBIZA_ENCRYPTION_KEYS_PREVIOUS: `v1:${validBase.SUBIZA_ENCRYPTION_KEY}`
    })
    expect(rotated.SUBIZA_ENCRYPTION_KEY).toBe(`v2:${validBase.SUBIZA_ENCRYPTION_KEY}`)
  })
})
