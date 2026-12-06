import { describe, expect, test } from 'bun:test'
import http from 'node:http'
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
const KEY_V2 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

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

  test('supports rotating currentVersion without overwriting previous keys and empty plaintexts', () => {
    const workspaceId = '01950000-0000-7000-8000-000000000001'
    const legacy = encryptSecret({
      plaintext: 'legacy-secret',
      workspaceId,
      keyConfig: { currentKeyHex: KEY_V0 }
    }).replace(/^v1:/, 'v0:')

    expect(needsReencryption({ ciphertext: legacy, currentVersion: 'v2' })).toBe(true)

    const decryptedLegacy = decryptSecret({
      ciphertext: legacy,
      workspaceId,
      keyConfig: {
        currentKeyHex: `v2:${KEY_V2}`,
        previousKeysRaw: `v0:${KEY_V0},v1:${KEY_V1}`
      }
    })
    expect(decryptedLegacy).toBe('legacy-secret')

    const v2Cipher = encryptSecret({
      plaintext: '',
      workspaceId,
      keyConfig: {
        currentKeyHex: KEY_V2,
        currentVersion: 'v2',
        previousKeysRaw: `v1:${KEY_V1}`
      }
    })
    expect(v2Cipher.startsWith('v2:')).toBe(true)
    expect(
      decryptSecret({
        ciphertext: v2Cipher,
        workspaceId,
        keyConfig: {
          currentKeyHex: `v2:${KEY_V2}`,
          previousKeysRaw: `v1:${KEY_V1}`
        }
      })
    ).toBe('')

    // Colliding current version in previousKeysRaw must throw instead of silently overwriting
    expect(() =>
      encryptSecret({
        plaintext: 'test',
        workspaceId,
        keyConfig: {
          currentKeyHex: `v2:${KEY_V2}`,
          previousKeysRaw: `v2:${KEY_V1}`
        }
      })
    ).toThrow()

    // Malformed IV length must fail explicitly
    const parts = v2Cipher.split(':')
    expect(() =>
      decryptSecret({
        ciphertext: `${parts[0]}:AA:${parts[2]}:${parts[3]}`,
        workspaceId,
        keyConfig: { currentKeyHex: `v2:${KEY_V2}` }
      })
    ).toThrow()
  })

  test('blocks private, loopback, IPv6-mapped hex, NAT64, and metadata IPs unless allowlisted', async () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true)
    expect(isPrivateIp('10.20.30.40')).toBe(true)
    expect(isPrivateIp('169.254.169.254')).toBe(true)
    expect(isPrivateIp('::1')).toBe(true)
    expect(isPrivateIp('[::1]')).toBe(true)
    expect(isPrivateIp('0:0:0:0:0:0:0:1')).toBe(true)
    expect(isPrivateIp('::ffff:192.168.1.10')).toBe(true)
    expect(isPrivateIp('::ffff:7f00:1')).toBe(true)
    expect(isPrivateIp('::ffff:a9fe:a9fe')).toBe(true)
    expect(isPrivateIp('64:ff9b::127.0.0.1')).toBe(true)
    expect(isPrivateIp('2002:7f00:0001::')).toBe(true)
    expect(isPrivateIp('93.184.216.34')).toBe(false)
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false)

    await expect(
      assertSafeOutboundUrl({ url: 'http://169.254.169.254/latest/meta-data/' })
    ).rejects.toThrow()
    await expect(
      assertSafeOutboundUrl({ url: 'http://[::ffff:169.254.169.254]/' })
    ).rejects.toThrow()
    await expect(assertSafeOutboundUrl({ url: 'http://[::1]:8080/mcp' })).rejects.toThrow()
    await expect(assertSafeOutboundUrl({ url: 'http://127.0.0.1:8080/mcp' })).rejects.toThrow()

    const allowed = await assertSafeOutboundUrl({
      url: 'http://127.0.0.1:8080/mcp',
      allowlist: '127.0.0.1'
    })
    expect(allowed.resolvedAddress).toBe('127.0.0.1')
  })

  test('strips sensitive headers and switches POST->GET across redirects while capping bytes', async () => {
    const seenRequests: Array<{ method: string; headers: http.IncomingHttpHeaders }> = []
    const targetServer = http.createServer((req, res) => {
      seenRequests.push({ method: req.method ?? 'GET', headers: req.headers })
      if (req.url === '/big') {
        res.writeHead(200, { 'content-type': 'text/plain' })
        res.end('x'.repeat(2048))
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
    })

    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()))
    const targetAddr = targetServer.address() as { port: number }

    const redirectServer = http.createServer((req, res) => {
      seenRequests.push({ method: req.method ?? 'GET', headers: req.headers })
      res.writeHead(302, {
        location: `http://127.0.0.1:${targetAddr.port}/final`
      })
      res.end()
    })

    await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', () => resolve()))
    const redirectAddr = redirectServer.address() as { port: number }

    try {
      const result = await safeOutboundFetch(`http://127.0.0.1:${redirectAddr.port}/start`, {
        allowlist: '127.0.0.1',
        method: 'POST',
        body: 'secret-body',
        headers: {
          authorization: 'Bearer secret',
          'x-api-key': 'k_123',
          'x-custom': 'keep'
        }
      })
      expect(new TextDecoder().decode(result.bytes)).toBe('ok')
      expect(seenRequests).toHaveLength(2)
      expect(seenRequests[0]?.method).toBe('POST')
      expect(seenRequests[0]?.headers.authorization).toBe('Bearer secret')
      expect(seenRequests[0]?.headers['x-api-key']).toBe('k_123')
      expect(seenRequests[1]?.method).toBe('GET')
      expect(seenRequests[1]?.headers.authorization).toBeUndefined()
      expect(seenRequests[1]?.headers['x-api-key']).toBeUndefined()
      expect(seenRequests[1]?.headers['x-custom']).toBe('keep')

      await expect(
        safeOutboundFetch(`http://127.0.0.1:${targetAddr.port}/big`, {
          allowlist: '127.0.0.1',
          maxBytes: 512
        })
      ).rejects.toThrow(/safety limit/)
    } finally {
      redirectServer.close()
      targetServer.close()
    }
  })
})
