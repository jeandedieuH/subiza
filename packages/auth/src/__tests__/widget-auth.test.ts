import { describe, expect, test } from 'bun:test'
import {
  computeWidgetUserHash,
  signWidgetToken,
  verifyWidgetToken,
  verifyWidgetUserHash
} from '../widget-auth'

describe('@subiza/auth widget HMAC & ephemeral tokens', () => {
  const hmacSecret = 'whsec_test_secret_for_hmac_verification'
  const tokenSecret = 'test-better-auth-secret-at-least-32-characters'

  test('computes and verifies HMAC-SHA256 userHash in constant time', () => {
    const hash = computeWidgetUserHash({ hmacSecret, externalUserId: 'cust_123' })
    expect(hash).toHaveLength(64)
    expect(verifyWidgetUserHash({ hmacSecret, externalUserId: 'cust_123', userHash: hash })).toBe(
      true
    )
    expect(verifyWidgetUserHash({ hmacSecret, externalUserId: 'cust_999', userHash: hash })).toBe(
      false
    )
    expect(
      verifyWidgetUserHash({ hmacSecret, externalUserId: 'cust_123', userHash: 'not-hex' })
    ).toBe(false)
  })

  test('signs, verifies, and rejects tampered or expired widget tokens', () => {
    const token = signWidgetToken({
      secret: tokenSecret,
      payload: {
        workspaceId: 'ws-uuid',
        contactId: 'cnt-uuid',
        anonymousToken: 'anon-abc'
      }
    })

    const verified = verifyWidgetToken({ secret: tokenSecret, token })
    expect(verified).not.toBeNull()
    expect(verified?.workspaceId).toBe('ws-uuid')
    expect(verified?.contactId).toBe('cnt-uuid')
    expect(verified?.anonymousToken).toBe('anon-abc')

    // Tampered token fails signature check
    const tampered = `${token.slice(0, -4)}xxxx`
    expect(verifyWidgetToken({ secret: tokenSecret, token: tampered })).toBeNull()

    // Expired token fails exp check
    const expired = signWidgetToken({
      secret: tokenSecret,
      payload: {
        workspaceId: 'ws-uuid',
        contactId: 'cnt-uuid',
        ttlSeconds: -10
      }
    })
    expect(verifyWidgetToken({ secret: tokenSecret, token: expired })).toBeNull()
  })
})
