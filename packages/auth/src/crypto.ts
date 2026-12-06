import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const DEFAULT_ENVELOPE_VERSION = 'v1'
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16

export interface KeyRingConfig {
  currentKeyHex: string
  currentVersion?: string | undefined
  previousKeysRaw?: string | undefined
}

interface ParsedKeyRing {
  currentVersion: string
  keys: Map<string, Buffer>
}

function parseCurrentKey(raw: string, explicitVersion?: string): { version: string; key: Buffer } {
  const trimmed = raw.trim()
  const sepIndex = trimmed.indexOf(':')
  if (sepIndex > 0) {
    const version = trimmed.slice(0, sepIndex).trim()
    const hex = trimmed.slice(sepIndex + 1).trim()
    return { version, key: parseHexKey(hex, version) }
  }
  const version = explicitVersion?.trim() || DEFAULT_ENVELOPE_VERSION
  return { version, key: parseHexKey(trimmed, version) }
}

export function parseKeyRing(config: KeyRingConfig): ParsedKeyRing {
  const keys = new Map<string, Buffer>()
  const current = parseCurrentKey(config.currentKeyHex, config.currentVersion)
  keys.set(current.version, current.key)

  const previous = config.previousKeysRaw?.trim()
  if (previous) {
    for (const entry of previous.split(',')) {
      const trimmed = entry.trim()
      if (!trimmed) continue

      const sepIndex = trimmed.indexOf(':')
      if (sepIndex <= 0) {
        throw new Error('Previous encryption keys must use "<version>:<64-hex>" format')
      }

      const version = trimmed.slice(0, sepIndex).trim()
      if (version === current.version) {
        throw new Error(
          `Previous encryption key version "${version}" collides with current key version`
        )
      }
      const hex = trimmed.slice(sepIndex + 1).trim()
      keys.set(version, parseHexKey(hex, version))
    }
  }

  return { currentVersion: current.version, keys }
}

function parseHexKey(hex: string, version: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`Encryption key "${version}" must be a 64-character hex string`)
  }
  return Buffer.from(hex, 'hex')
}

export interface EncryptSecretInput {
  plaintext: string
  workspaceId: string
  keyConfig: KeyRingConfig
}

/**
 * Encrypts workspace secrets with AES-256-GCM and binds workspaceId as AAD
 * so ciphertext cannot be transplanted across tenant rows.
 */
export function encryptSecret({ plaintext, workspaceId, keyConfig }: EncryptSecretInput): string {
  if (!workspaceId) throw new Error('workspaceId is required for AAD binding')

  const ring = parseKeyRing(keyConfig)
  const key = ring.keys.get(ring.currentVersion)
  if (!key) throw new Error(`Missing key for version ${ring.currentVersion}`)

  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(workspaceId, 'utf8'))

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  return [
    ring.currentVersion,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url')
  ].join(':')
}

export interface DecryptSecretInput {
  ciphertext: string
  workspaceId: string
  keyConfig: KeyRingConfig
}

export function decryptSecret({ ciphertext, workspaceId, keyConfig }: DecryptSecretInput): string {
  if (!workspaceId) throw new Error('workspaceId is required for AAD verification')

  const parts = ciphertext.split(':')
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted secret envelope')
  }

  const [version, ivB64, tagB64, payloadB64] = parts
  if (!version || !ivB64 || !tagB64 || payloadB64 === undefined) {
    throw new Error('Incomplete encrypted secret envelope')
  }

  const ring = parseKeyRing(keyConfig)
  const key = ring.keys.get(version)
  if (!key) {
    throw new Error(`No decryption key available for envelope version "${version}"`)
  }

  const iv = Buffer.from(ivB64, 'base64url')
  const tag = Buffer.from(tagB64, 'base64url')
  if (iv.length !== IV_BYTES || tag.length !== AUTH_TAG_BYTES) {
    throw new Error('Malformed encrypted secret IV or authentication tag length')
  }

  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(workspaceId, 'utf8'))
  decipher.setAuthTag(tag)

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payloadB64, 'base64url')),
    decipher.final()
  ])
  return decrypted.toString('utf8')
}

export function needsReencryption(input: { ciphertext: string; currentVersion?: string }): boolean {
  const expected = input.currentVersion ?? DEFAULT_ENVELOPE_VERSION
  const [version] = input.ciphertext.split(':')
  return version !== expected
}
