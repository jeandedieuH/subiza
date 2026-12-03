import { describe, expect, test } from 'bun:test'
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  isPrivateIp,
  needsReencryption,
  safeOutboundFetch
} from '../index'

const KEY_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const KEY_V0 = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'

describe('@subiza/auth AES-256-GCM & SSRF', () => {
  test('encrypts and decrypts secrets bound to workspace AAD', () => {
    const workspaceA = '01950000-0000-7000-8000-000000000001'
    const workspaceB = '01950000-0000-7000-8000-000000000002'

    const ciphertext = encryptSecret({
      plaintext: 'sk-live-secret-token',
      workspaceId: workspaceA,
      keyConfig: { currentKeyHex: KEY_V1 }
    })

    expect(ciphertext.startsWith('v1:')).toBe(true)
    expect(
      decryptSecret({
        ciphertext,
        workspaceId: workspaceA,
        keyConfig: { currentKeyHex: KEY_V1 }
      })
    ).toBe('sk-live-secret-token')

    // Attempting to decrypt using Workspace B's AAD must fail authentication tag check
    expect(() =>
      decryptSecret({
        ciphertext,
        workspaceId: workspaceB,
        keyConfig: { currentKeyHex: KEY_V1 }
      })
    ).toThrow()
  })

  test('supports decrypting rotated envelopes via previousKeysRaw', () => {
    const workspaceId = '01950000-0000-7000-8000-000000000001'
    const legacy = encryptSecret({
      plaintext: 'legacy-secret',
      workspaceId,
      keyConfig: { currentKeyHex: KEY_V0 }
    }).replace(/^v1:/, 'v0:')

    expect(needsReencryption({ ciphertext: legacy, currentVersion: 'v1' })).toBe(true)

    const decrypted = decryptSecret({
      ciphertext: legacy,
      workspaceId,
      keyConfig: {
        currentKeyHex: KEY_V1,
        previousKeysRaw: `v0:${KEY_V0}`
      }
    })
    expect(decrypted).toBe('legacy-secret')
  })

  test('blocks private, loopback, and metadata IPs unless allowlisted', async () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true)
    expect(isPrivateIp('10.20.30.40')).toBe(true)
    expect(isPrivateIp('169.254.169.254')).toBe(true)
    expect(isPrivateIp('::1')).toBe(true)
    expect(isPrivateIp('::ffff:192.168.1.10')).toBe(true)
    expect(isPrivateIp('93.184.216.34')).toBe(false)

    await expect(
      assertSafeOutboundUrl({ url: 'http://169.254.169.254/latest/meta-data/' })
    ).rejects.toThrow()

    await expect(assertSafeOutboundUrl({ url: 'http://127.0.0.1:8080/mcp' })).rejects.toThrow()

    const allowed = await assertSafeOutboundUrl({
      url: 'http://127.0.0.1:8080/mcp',
      allowlist: '127.0.0.1'
    })
    expect(allowed.resolvedAddress).toBe('127.0.0.1')
  })

  test('does not forward credentials across cross-origin safe-fetch redirects', async () => {
    const originalFetch = globalThis.fetch
    const seenHeaders: Array<Record<string, string>> = []
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      seenHeaders.push({ ...((init?.headers ?? {}) as Record<string, string>) })
      if (seenHeaders.length === 1) {
        return new Response(null, {
          status: 302,
          headers: { location: 'http://8.8.8.8/redirected' }
        })
      }
      return new Response('ok', { status: 200 })
    }) as typeof fetch

    try {
      const result = await safeOutboundFetch('http://93.184.216.34/start', {
        headers: { authorization: 'Bearer secret' }
      })
      expect(new TextDecoder().decode(result.bytes)).toBe('ok')
      expect(seenHeaders).toHaveLength(2)
      expect(seenHeaders[0]?.authorization).toBe('Bearer secret')
      expect(seenHeaders[1]?.authorization).toBeUndefined()
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
