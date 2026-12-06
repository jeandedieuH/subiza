import { safeOutboundFetch } from '@subiza/auth'

const textEncoder = new TextEncoder()

export function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

export function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4)
  return new Uint8Array(Buffer.from(padded, 'base64'))
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const out = new Uint8Array(totalLength)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer.slice(
      keyBytes.byteOffset,
      keyBytes.byteOffset + keyBytes.byteLength
    ) as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  )
  return new Uint8Array(sig)
}

export interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

export async function createVapidAuthorizationHeader({
  endpoint,
  vapid,
  ttlSeconds = 12 * 3600
}: {
  endpoint: string
  vapid: VapidConfig
  ttlSeconds?: number
}): Promise<string> {
  const pubRaw = fromBase64Url(vapid.publicKey)
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('VAPID_PUBLIC_KEY must be an uncompressed 65-byte P-256 point in base64url')
  }
  const privRaw = fromBase64Url(vapid.privateKey)
  if (privRaw.length !== 32) {
    throw new Error('VAPID_PRIVATE_KEY must be a 32-byte P-256 scalar in base64url')
  }

  const x = toBase64Url(pubRaw.slice(1, 33))
  const y = toBase64Url(pubRaw.slice(33, 65))
  const d = toBase64Url(privRaw)

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )

  const audience = new URL(endpoint).origin
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds
  const headerB64 = toBase64Url(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claimsB64 = toBase64Url(
    textEncoder.encode(JSON.stringify({ aud: audience, exp, sub: vapid.subject }))
  )
  const unsigned = `${headerB64}.${claimsB64}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    textEncoder.encode(unsigned)
  )
  const jwt = `${unsigned}.${toBase64Url(new Uint8Array(signature))}`
  return `vapid t=${jwt}, k=${vapid.publicKey}`
}

export async function encryptWebPushPayload({
  plaintext,
  p256dh,
  authSecret
}: {
  plaintext: Uint8Array
  p256dh: string
  authSecret: string
}): Promise<{ body: Uint8Array; salt: Uint8Array; serverPublicKey: Uint8Array }> {
  const uaPublic = fromBase64Url(p256dh)
  const authBytes = fromBase64Url(authSecret)
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid p256dh subscriber public key')
  }
  if (authBytes.length !== 16) {
    throw new Error('Invalid auth subscriber secret')
  }

  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits'
  ])
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey))
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic.buffer.slice(
      uaPublic.byteOffset,
      uaPublic.byteOffset + uaPublic.byteLength
    ) as ArrayBuffer,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, ephemeral.privateKey, 256)
  )

  const salt = crypto.getRandomValues(new Uint8Array(16))
  const prkKey = await hmacSha256(authBytes, ecdhSecret)
  const keyInfo = concatBytes(
    textEncoder.encode('WebPush: info\0'),
    uaPublic,
    asPublic,
    new Uint8Array([0x01])
  )
  const ikm = await hmacSha256(prkKey, keyInfo)

  const prk = await hmacSha256(salt, ikm)
  const cekFull = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([0x01]))
  )
  const nonceFull = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode('Content-Encoding: nonce\0'), new Uint8Array([0x01]))
  )

  const cek = cekFull.slice(0, 16)
  const nonce = nonceFull.slice(0, 12)

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt'])
  const paddedPlaintext = concatBytes(plaintext, new Uint8Array([0x02]))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      paddedPlaintext.buffer.slice(
        paddedPlaintext.byteOffset,
        paddedPlaintext.byteOffset + paddedPlaintext.byteLength
      ) as ArrayBuffer
    )
  )

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096, false)
  header[20] = asPublic.length
  header.set(asPublic, 21)

  return {
    body: concatBytes(header, ciphertext),
    salt,
    serverPublicKey: asPublic
  }
}

export async function buildWebPushRequest({
  endpoint,
  p256dh,
  authSecret,
  payload,
  vapid,
  ttlSeconds = 86_400
}: {
  endpoint: string
  p256dh: string
  authSecret: string
  payload: unknown
  vapid: VapidConfig
  ttlSeconds?: number
}) {
  const plaintext = textEncoder.encode(JSON.stringify(payload))
  const [{ body }, authorization] = await Promise.all([
    encryptWebPushPayload({ plaintext, p256dh, authSecret }),
    createVapidAuthorizationHeader({ endpoint, vapid })
  ])

  return {
    url: endpoint,
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttlSeconds),
      Urgency: 'normal'
    },
    body
  }
}

export async function sendWebPushNotification({
  endpoint,
  p256dh,
  authSecret,
  payload,
  vapid,
  allowlist
}: {
  endpoint: string
  p256dh: string
  authSecret: string
  payload: unknown
  vapid: VapidConfig
  allowlist?: string | undefined
}): Promise<{ ok: boolean; status: number; gone: boolean }> {
  const request = await buildWebPushRequest({ endpoint, p256dh, authSecret, payload, vapid })
  const { response } = await safeOutboundFetch(request.url, {
    allowlist,
    method: 'POST',
    headers: request.headers,
    body: new Uint8Array(request.body)
  })
  return {
    ok: response.ok,
    status: response.status,
    gone: response.status === 404 || response.status === 410
  }
}
