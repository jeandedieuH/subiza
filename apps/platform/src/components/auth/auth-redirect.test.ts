import { describe, expect, test } from 'bun:test'
import {
  buildAuthCallbackUrl,
  classifyAuthErrorCode,
  extractAuthUrlError,
  isSafeInternalPath
} from './auth-redirect'

describe('auth redirect & error helpers', () => {
  test('isSafeInternalPath accepts relative app paths and rejects open redirects', () => {
    expect(isSafeInternalPath('/invite/abc123')).toBe(true)
    expect(isSafeInternalPath('/settings/billing?selectedPlan=growth')).toBe(true)
    expect(isSafeInternalPath('/')).toBe(true)

    expect(isSafeInternalPath(null)).toBe(false)
    expect(isSafeInternalPath('')).toBe(false)
    expect(isSafeInternalPath('//evil.com')).toBe(false)
    expect(isSafeInternalPath('https://evil.com/invite/abc')).toBe(false)
    expect(isSafeInternalPath('javascript:alert(1)')).toBe(false)
    expect(isSafeInternalPath('/foo\\bar')).toBe(false)
    expect(isSafeInternalPath('/foo\nbar')).toBe(false)
  })

  test('buildAuthCallbackUrl prioritizes safe postLoginPath over selectedPlan', () => {
    expect(
      buildAuthCallbackUrl({
        origin: 'https://app.subiza.xyz/',
        postLoginPath: '/invite/tok_1',
        selectedPlan: 'growth'
      })
    ).toBe('https://app.subiza.xyz/invite/tok_1')

    expect(
      buildAuthCallbackUrl({
        origin: 'https://app.subiza.xyz',
        postLoginPath: '//evil.com',
        selectedPlan: 'starter'
      })
    ).toBe('https://app.subiza.xyz/?plan=starter')

    expect(
      buildAuthCallbackUrl({
        origin: 'https://app.subiza.xyz'
      })
    ).toBe('https://app.subiza.xyz')
  })

  test('extractAuthUrlError reads error and error_description params', () => {
    expect(extractAuthUrlError('')).toBeNull()
    expect(extractAuthUrlError('?plan=growth')).toBeNull()
    expect(extractAuthUrlError('?error=access_denied&error_description=User+canceled')).toEqual({
      code: 'access_denied',
      description: 'User canceled'
    })
    expect(extractAuthUrlError('?error=EXPIRED_TOKEN')).toEqual({
      code: 'EXPIRED_TOKEN',
      description: null
    })
  })

  test('classifyAuthErrorCode maps known codes and falls back to description or unknown', () => {
    expect(classifyAuthErrorCode('access_denied')).toEqual({
      kind: 'known',
      code: 'access_denied'
    })
    expect(classifyAuthErrorCode('EXPIRED_TOKEN')).toEqual({
      kind: 'known',
      code: 'EXPIRED_TOKEN'
    })
    expect(classifyAuthErrorCode('custom_code', 'Provider returned an error')).toEqual({
      kind: 'description',
      message: 'Provider returned an error'
    })
    expect(classifyAuthErrorCode('unknown_code')).toEqual({ kind: 'unknown' })
  })
})
