import { z } from 'zod'

/**
 * Deterministic prefix map for public-facing UUIDv7 identifiers.
 * Keeps internal storage as native Postgres UUID while making API/UI IDs self-describing.
 */
export const ID_PREFIXES = {
  workspace: 'ws',
  user: 'usr',
  contact: 'cnt',
  conversation: 'conv',
  event: 'evt',
  collection: 'col',
  article: 'art',
  workflow: 'wf',
  mcpServer: 'mcp',
  webhook: 'wh',
  liveCard: 'card',
  apiKey: 'key',
  team: 'tm',
  attachment: 'att',
  channelConnection: 'chn',
  emailThreadRef: 'eref',
  kbSource: 'src',
  kbReindexJob: 'rj',
  aiAgent: 'aia',
  aiUsage: 'aiu',
  mcpApproval: 'mpa',
  whatsappTemplate: 'wtp',
  proactiveTrigger: 'ptr',
  mobileDevice: 'mdv',
  csatRating: 'csr',
  gdprRequest: 'gdr',
  invitation: 'inv',
  migrationImport: 'mig',
  platformAiProvider: 'aip',
  platformAiModel: 'aim',
  platformRoutingProfile: 'arp',
  platformAuditLog: 'pal',
  impersonationSession: 'imp',
  notification: 'ntf',
  assignmentPolicy: 'ap',
  label: 'lbl',
  savedView: 'sv',
  company: 'cmp',
  contactNote: 'note',
  customAttribute: 'attr',
  savedSegment: 'seg',
  aiAgentBinding: 'aab',
  copilotThread: 'cpt',
  copilotMessage: 'cpm',
  aiMonitor: 'aimn',
  aiMonitorMatch: 'aimm',
  aiKbSuggestion: 'kbs',
  kbPortal: 'kbp',
  kbArticleFeedback: 'kbf',
  kbMedia: 'kbm',
  customRole: 'role',
  ssoProvider: 'sso',
  subscription: 'sub',
  aiCreditEntry: 'crd',
  aiCreditLot: 'lot',
  paymentIntent: 'pay'
} as const

export type IdEntity = keyof typeof ID_PREFIXES

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const uuidSchema = z.string().uuid()

interface BunLikeGlobal {
  Bun?: {
    randomUUIDv7?: () => string
  }
}

/**
 * Generates a time-ordered UUIDv7 using Bun's native implementation when available,
 * with a Web Crypto RFC 9562 fallback so @subiza/shared stays browser-safe.
 */
export function generateUuidV7(): string {
  const bunUuidV7 = (globalThis as BunLikeGlobal).Bun?.randomUUIDv7
  if (typeof bunUuidV7 === 'function') return bunUuidV7()

  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const timestamp = BigInt(Date.now())
  bytes[0] = Number((timestamp >> 40n) & 0xffn)
  bytes[1] = Number((timestamp >> 32n) & 0xffn)
  bytes[2] = Number((timestamp >> 24n) & 0xffn)
  bytes[3] = Number((timestamp >> 16n) & 0xffn)
  bytes[4] = Number((timestamp >> 8n) & 0xffn)
  bytes[5] = Number(timestamp & 0xffn)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

export function toPublicId(entity: IdEntity, uuid: string): string {
  if (!isValidUuid(uuid)) throw new Error(`Invalid UUID provided for ${entity}: ${uuid}`)
  return `${ID_PREFIXES[entity]}_${uuid.toLowerCase()}`
}

export function safeParsePublicId(entity: IdEntity, publicId: string): string | null {
  const expectedPrefix = `${ID_PREFIXES[entity]}_`
  if (!publicId.startsWith(expectedPrefix)) return null

  const rawUuid = publicId.slice(expectedPrefix.length)
  if (!isValidUuid(rawUuid)) return null

  return rawUuid.toLowerCase()
}

export function parsePublicId(entity: IdEntity, publicId: string): string {
  const parsed = safeParsePublicId(entity, publicId)
  if (!parsed) {
    throw new Error(`Invalid ${entity} public ID: expected prefix "${ID_PREFIXES[entity]}_"`)
  }
  return parsed
}

/** Accepts either a prefixed public ID (e.g. ws_<uuid>) or raw UUID and normalizes to raw UUID. */
export function flexibleIdSchema(entity: IdEntity) {
  return z.string().transform((value, ctx) => {
    const trimmed = value.trim()
    if (isValidUuid(trimmed)) return trimmed.toLowerCase()

    const parsed = safeParsePublicId(entity, trimmed)
    if (parsed) return parsed

    ctx.addIssue({
      code: 'custom',
      message: `Expected valid UUID or "${ID_PREFIXES[entity]}_<uuid>" identifier`
    })
    return z.NEVER
  })
}

export function publicIdSchema(entity: IdEntity) {
  return z.string().transform((value, ctx) => {
    const parsed = safeParsePublicId(entity, value.trim())
    if (parsed) return parsed

    ctx.addIssue({
      code: 'custom',
      message: `Expected valid "${ID_PREFIXES[entity]}_<uuid>" identifier`
    })
    return z.NEVER
  })
}
