import { describe, expect, test } from 'bun:test'
import { buildWebPushRequest, fromBase64Url, toBase64Url } from '../modules/notifications/web-push'

describe('Web Push RFC 8291 & VAPID RFC 8292', () => {
  test('buildWebPushRequest encrypts payload with aes128gcm header and signs ES256 VAPID JWT', async () => {
    const vapidPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    )
    const vapidJwk = await crypto.subtle.exportKey('jwk', vapidPair.privateKey)
    const vapidPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', vapidPair.publicKey))

    const subscriberPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits']
    )
    const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', subscriberPair.publicKey))
    const authSecret = crypto.getRandomValues(new Uint8Array(16))

    const req = await buildWebPushRequest({
      endpoint: 'https://fcm.googleapis.com/fcm/send/test-sub',
      p256dh: toBase64Url(uaPubRaw),
      authSecret: toBase64Url(authSecret),
      payload: { title: 'New mention', body: 'Hello world' },
      vapid: {
        publicKey: toBase64Url(vapidPubRaw),
        privateKey: vapidJwk.d as string,
        subject: 'mailto:ops@subiza.dev'
      }
    })

    expect(req.headers['Content-Encoding']).toBe('aes128gcm')
    expect(req.headers['Content-Type']).toBe('application/octet-stream')
    expect(req.headers.Authorization.startsWith('vapid t=')).toBe(true)

    // RFC 8291 header: 16B salt + 4B rs (4096) + 1B idlen (65) + 65B ephemeral pubkey + ciphertext
    expect(req.body.byteLength).toBeGreaterThan(86)
    expect(new DataView(req.body.buffer, req.body.byteOffset).getUint32(16, false)).toBe(4096)
    expect(req.body[20]).toBe(65)
    expect(req.body[21]).toBe(0x04)

    // Verify VAPID JWT structure and claims
    const tokenPart = req.headers.Authorization.split('t=')[1]?.split(',')[0] ?? ''
    const [hdr, claims, sig] = tokenPart.split('.')
    expect(hdr).toBeTruthy()
    expect(claims).toBeTruthy()
    expect(fromBase64Url(sig ?? '').length).toBe(64)
    const decodedClaims = JSON.parse(Buffer.from(fromBase64Url(claims ?? '')).toString('utf8')) as {
      aud: string
      sub: string
    }
    expect(decodedClaims.aud).toBe('https://fcm.googleapis.com')
    expect(decodedClaims.sub).toBe('mailto:ops@subiza.dev')
  })
})
