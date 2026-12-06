import { createHash, createHmac } from 'node:crypto'
import { mkdir, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type { AppEnv } from '@subiza/env/server'

export interface PutObjectInput {
  key: string
  bytes: Uint8Array
  contentType: string
}

export interface StoredObject {
  bytes: Uint8Array
  contentType?: string | undefined
}

export interface StorageDriver {
  putObject(input: PutObjectInput): Promise<void>
  getObject(key: string): Promise<StoredObject | null>
  deleteObject(key: string): Promise<void>
}

export interface ValidateAttachmentInput {
  filename: string
  mimeType: string
  bytes: Uint8Array
  maxBytes: number
}

export interface ValidatedAttachment {
  safeFilename: string
  mimeType: string
  sizeBytes: number
}

const ALLOWED_TEXT_MIMES = new Set(['text/plain', 'text/csv', 'application/json'])
const AUDIO_MP4_MIMES = new Set(['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'])
const ALLOWED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'pdf',
  'mp3',
  'ogg',
  'oga',
  'opus',
  'webm',
  'wav',
  'm4a',
  'mp4',
  'aac',
  'txt',
  'csv',
  'json',
  'log',
  'md'
])

const MAGIC_SIGNATURES: ReadonlyArray<{
  mimeType: string
  match: (bytes: Uint8Array) => boolean
  resolveMime?: (normalizedMime: string, filename: string) => string
}> = [
  {
    mimeType: 'image/png',
    match: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a
  },
  {
    mimeType: 'image/jpeg',
    match: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  },
  {
    mimeType: 'image/gif',
    match: (b) =>
      b.length >= 6 &&
      b[0] === 0x47 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x38 &&
      (b[4] === 0x37 || b[4] === 0x39) &&
      b[5] === 0x61
  },
  {
    mimeType: 'image/webp',
    match: (b) =>
      b.length >= 12 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x45 &&
      b[10] === 0x42 &&
      b[11] === 0x50
  },
  {
    mimeType: 'application/pdf',
    match: (b) => b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46
  },
  {
    mimeType: 'audio/mpeg',
    match: (b) =>
      b.length >= 3 &&
      ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) ||
        (b[0] === 0xff &&
          ((b[1] ?? 0) & 0xe0) === 0xe0 &&
          ((b[1] ?? 0) & 0x18) !== 0x08 &&
          ((b[1] ?? 0) & 0x06) === 0x02 &&
          ((b[2] ?? 0) & 0xf0) !== 0xf0))
  },
  {
    mimeType: 'audio/ogg',
    match: (b) => b.length >= 4 && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53
  },
  {
    mimeType: 'audio/webm',
    match: (b) => b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
    resolveMime: (normalizedMime) => (normalizedMime === 'video/webm' ? 'video/webm' : 'audio/webm')
  },
  {
    mimeType: 'audio/wav',
    match: (b) =>
      b.length >= 12 &&
      b[0] === 0x52 &&
      b[1] === 0x49 &&
      b[2] === 0x46 &&
      b[3] === 0x46 &&
      b[8] === 0x57 &&
      b[9] === 0x41 &&
      b[10] === 0x56 &&
      b[11] === 0x45
  },
  {
    mimeType: 'video/mp4',
    match: (b) =>
      b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70,
    resolveMime: (normalizedMime, filename) =>
      AUDIO_MP4_MIMES.has(normalizedMime) || filename.toLowerCase().endsWith('.m4a')
        ? 'audio/mp4'
        : 'video/mp4'
  }
]

function sanitizeFilename(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'attachment'
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  return cleaned.length > 0 ? cleaned : 'attachment'
}

function isLikelyPlainText(bytes: Uint8Array): boolean {
  const sampleLength = Math.min(bytes.length, 65_536)
  for (let i = 0; i < sampleLength; i += 1) {
    const byte = bytes[i]
    if (byte === undefined) continue
    // Reject NUL bytes and non-whitespace ASCII control characters
    if (byte === 0 || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d)) {
      return false
    }
  }
  return true
}

function assertAllowedExtension(safeFilename: string): void {
  const match = /\.([a-zA-Z0-9]+)$/.exec(safeFilename)
  if (!match?.[1]) return
  if (!ALLOWED_EXTENSIONS.has(match[1].toLowerCase())) {
    throw new Error(`Unsupported or unsafe attachment file extension: .${match[1]}`)
  }
}

/**
 * Enforces size caps, sanitizes filenames, and validates file contents via magic bytes
 * so disguised executables or active HTML/SVG payloads cannot be uploaded.
 */
export function validateAttachmentUpload({
  filename,
  mimeType,
  bytes,
  maxBytes
}: ValidateAttachmentInput): ValidatedAttachment {
  if (bytes.byteLength === 0) {
    throw new Error('Attachment cannot be empty')
  }
  if (bytes.byteLength > maxBytes) {
    throw new Error(`Attachment exceeds maximum size of ${maxBytes} bytes`)
  }

  const safeFilename = sanitizeFilename(filename)
  assertAllowedExtension(safeFilename)

  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? ''
  if (
    normalizedMime === 'image/svg+xml' ||
    normalizedMime === 'text/html' ||
    normalizedMime === 'application/javascript' ||
    normalizedMime === 'application/x-msdownload'
  ) {
    throw new Error(`Unsupported or unsafe attachment type: ${normalizedMime}`)
  }

  const detectedMagic = MAGIC_SIGNATURES.find((sig) => sig.match(bytes))
  if (detectedMagic) {
    const resolvedMime = detectedMagic.resolveMime
      ? detectedMagic.resolveMime(normalizedMime, safeFilename)
      : detectedMagic.mimeType
    return {
      safeFilename,
      mimeType: resolvedMime,
      sizeBytes: bytes.byteLength
    }
  }

  if (ALLOWED_TEXT_MIMES.has(normalizedMime) && isLikelyPlainText(bytes)) {
    return {
      safeFilename,
      mimeType: normalizedMime,
      sizeBytes: bytes.byteLength
    }
  }

  throw new Error(
    `Unsupported attachment format (${normalizedMime || 'unknown'}). Allowed: PNG, JPEG, GIF, WebP, PDF, MP3, OGG, WebM, WAV, M4A, MP4, TXT, CSV, JSON`
  )
}

export class LocalDiskStorage implements StorageDriver {
  private readonly baseDir: string

  constructor(baseDir: string) {
    this.baseDir = resolve(baseDir)
  }

  private resolveSafePath(key: string): string {
    const normalizedKey = key.replace(/^\/+/, '')
    if (isAbsolute(normalizedKey)) {
      throw new Error('Invalid storage key path traversal attempt')
    }
    const target = resolve(this.baseDir, normalizedKey)
    const rel = relative(this.baseDir, target)
    if (!rel || isAbsolute(rel) || rel.startsWith('..') || resolve(this.baseDir, rel) !== target) {
      throw new Error('Invalid storage key path traversal attempt')
    }
    return target
  }

  async putObject({ key, bytes }: PutObjectInput): Promise<void> {
    const targetPath = this.resolveSafePath(key)
    await mkdir(dirname(targetPath), { recursive: true })
    await Bun.write(targetPath, bytes)
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const targetPath = this.resolveSafePath(key)
    const file = Bun.file(targetPath)
    if (!(await file.exists())) return null
    const buffer = await file.arrayBuffer()
    return { bytes: new Uint8Array(buffer) }
  }

  async deleteObject(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key)
    try {
      await unlink(targetPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}

export interface S3StorageConfig {
  endpoint: string
  bucket: string
  region: string
  accessKey: string
  secretKey: string
}

function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest()
}

export class S3Storage implements StorageDriver {
  private readonly config: S3StorageConfig

  constructor(config: S3StorageConfig) {
    this.config = config
  }

  private buildObjectUrl(key: string): URL {
    const base = this.config.endpoint.replace(/\/+$/, '')
    const encodedKey = key
      .replace(/^\/+/, '')
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/')
    return new URL(`${base}/${encodeURIComponent(this.config.bucket)}/${encodedKey}`)
  }

  private signHeaders({
    method,
    url,
    payloadHash,
    contentType
  }: {
    method: 'PUT' | 'GET' | 'DELETE'
    url: URL
    payloadHash: string
    contentType?: string | undefined
  }): Record<string, string> {
    const now = new Date()
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
    const dateStamp = amzDate.slice(0, 8)
    const host = url.host

    const headerMap: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate
    }
    if (contentType) {
      headerMap['content-type'] = contentType
    }

    const sortedKeys = Object.keys(headerMap).sort()
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k]}\n`).join('')
    const signedHeaders = sortedKeys.join(';')

    const canonicalRequest = [
      method,
      url.pathname,
      url.searchParams.toString(),
      canonicalHeaders,
      signedHeaders,
      payloadHash
    ].join('\n')

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n')

    const kDate = hmacSha256(`AWS4${this.config.secretKey}`, dateStamp)
    const kRegion = hmacSha256(kDate, this.config.region)
    const kService = hmacSha256(kRegion, 's3')
    const kSigning = hmacSha256(kService, 'aws4_request')
    const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex')

    return {
      ...headerMap,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    }
  }

  async putObject({ key, bytes, contentType }: PutObjectInput): Promise<void> {
    const url = this.buildObjectUrl(key)
    const payloadHash = sha256Hex(bytes)
    const headers = this.signHeaders({ method: 'PUT', url, payloadHash, contentType })

    const bodyBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer
    const response = await fetch(url, {
      method: 'PUT',
      headers,
      body: bodyBuffer,
      signal: AbortSignal.timeout(15_000)
    })
    if (!response.ok) {
      throw new Error(`S3 putObject failed (${response.status})`)
    }
  }

  async getObject(key: string): Promise<StoredObject | null> {
    const url = this.buildObjectUrl(key)
    const payloadHash = sha256Hex('')
    const headers = this.signHeaders({ method: 'GET', url, payloadHash })

    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15_000)
    })
    if (response.status === 404) return null
    if (!response.ok) {
      throw new Error(`S3 getObject failed (${response.status})`)
    }

    const bytes = new Uint8Array(await response.arrayBuffer())
    const contentType = response.headers.get('content-type') ?? undefined
    return { bytes, contentType }
  }

  async deleteObject(key: string): Promise<void> {
    const url = this.buildObjectUrl(key)
    const payloadHash = sha256Hex('')
    const headers = this.signHeaders({ method: 'DELETE', url, payloadHash })

    const response = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(15_000)
    })
    if (!response.ok && response.status !== 404) {
      throw new Error(`S3 deleteObject failed (${response.status})`)
    }
  }
}

export function createStorageDriver(env: AppEnv): StorageDriver {
  if (env.STORAGE_DRIVER === 's3') {
    if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY || !env.S3_SECRET_KEY) {
      throw new Error(
        'STORAGE_DRIVER=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY'
      )
    }
    return new S3Storage({
      endpoint: env.S3_ENDPOINT,
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      accessKey: env.S3_ACCESS_KEY,
      secretKey: env.S3_SECRET_KEY
    })
  }

  return new LocalDiskStorage(env.STORAGE_LOCAL_DIR)
}
