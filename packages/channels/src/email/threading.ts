import { createHmac, timingSafeEqual } from 'node:crypto'
import type { EmailAddressInfo } from './types'

/** Normalizes RFC 5322 Message-ID values to lowercase `<local@domain>` form. */
export function normalizeMessageId(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const angleMatch = /<([^<>@\s]+@[^<>@\s]+)>/.exec(trimmed)
  const core = angleMatch?.[1] ?? trimmed.replace(/^<+|>+$/g, '')
  if (!core.includes('@')) return null
  return `<${core.toLowerCase()}>`
}

/** Parses whitespace-separated or array-formatted RFC 5322 `References` header values. */
export function parseReferencesHeader(raw: string | string[] | null | undefined): string[] {
  if (!raw) return []
  const chunks = Array.isArray(raw) ? raw : raw.split(/\s+/)
  const seen = new Set<string>()
  const result: string[] = []

  for (const chunk of chunks) {
    const normalized = normalizeMessageId(chunk)
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }
  return result
}

export function normalizeEmailSubject(subject: string | null | undefined): string {
  if (!subject) return ''
  let normalized = subject.trim()
  let prev = ''
  while (normalized !== prev) {
    prev = normalized
    normalized = normalized
      .replace(/^(?:\[\d+\]\s*)?(?:re|fw|fwd|aw|sv|vs)\s*(?:\[\d+\])?:\s*/i, '')
      .trim()
  }
  return normalized
}

function compactUuid(uuid: string): string {
  return uuid.replace(/-/g, '').toLowerCase()
}

function expandUuid(compact: string): string | null {
  if (!/^[0-9a-f]{32}$/i.test(compact)) return null
  const c = compact.toLowerCase()
  return `${c.slice(0, 8)}-${c.slice(8, 12)}-${c.slice(12, 16)}-${c.slice(16, 20)}-${c.slice(20)}`
}

function computeReplyTokenSignature({
  workspaceId,
  compactConvId,
  secret
}: {
  workspaceId: string
  compactConvId: string
  secret: string
}): string {
  return createHmac('sha256', secret)
    .update(`${workspaceId}:${compactConvId}`, 'utf8')
    .digest('hex')
    .slice(0, 16)
}

/**
 * Builds a signed subaddressed Reply-To address (`reply+<convId>.<hmac16>@<replyDomain>`)
 * so replies from email clients that strip In-Reply-To/References still thread safely.
 */
export function generateReplyToAddress({
  workspaceId,
  conversationId,
  replyDomain,
  secret
}: {
  workspaceId: string
  conversationId: string
  replyDomain: string
  secret: string
}): string {
  const compactConvId = compactUuid(conversationId)
  const sig = computeReplyTokenSignature({ workspaceId, compactConvId, secret })
  return `reply+${compactConvId}.${sig}@${replyDomain.trim().toLowerCase()}`
}

export function verifyReplyToAddress({
  addresses,
  secret,
  workspaceId
}: {
  addresses: ReadonlyArray<EmailAddressInfo | string>
  secret: string
  workspaceId: string
}): { conversationId: string } | null {
  for (const entry of addresses) {
    const email = (typeof entry === 'string' ? entry : entry.email).trim().toLowerCase()
    const localPart = email.split('@')[0] ?? ''
    if (!localPart.startsWith('reply+')) continue

    const token = localPart.slice('reply+'.length)
    const dotIndex = token.indexOf('.')
    if (dotIndex <= 0) continue

    const compactConvId = token.slice(0, dotIndex)
    const providedSig = token.slice(dotIndex + 1)
    const conversationId = expandUuid(compactConvId)
    if (!conversationId || !/^[0-9a-f]{16}$/.test(providedSig)) continue

    const expectedSig = computeReplyTokenSignature({ workspaceId, compactConvId, secret })
    const providedBuf = Buffer.from(providedSig, 'utf8')
    const expectedBuf = Buffer.from(expectedSig, 'utf8')
    if (providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf)) {
      return { conversationId }
    }
  }
  return null
}

/**
 * Suppresses RFC 3834 / bulk / out-of-office / bounce messages to prevent auto-reply loops.
 */
export function detectAutoReply(
  headers: Record<string, string>,
  fromEmail: string
): { isAutoReply: boolean; reason?: string } {
  const normalizedHeaders: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    normalizedHeaders[k.toLowerCase()] = v.trim()
  }

  const autoSubmitted = normalizedHeaders['auto-submitted']?.toLowerCase()
  if (autoSubmitted && autoSubmitted !== 'no') {
    return { isAutoReply: true, reason: `Auto-Submitted: ${autoSubmitted}` }
  }

  const precedence = normalizedHeaders.precedence?.toLowerCase()
  if (
    precedence &&
    (precedence === 'bulk' ||
      precedence === 'junk' ||
      precedence === 'list' ||
      precedence === 'auto_reply')
  ) {
    return { isAutoReply: true, reason: `Precedence: ${precedence}` }
  }

  const xAutoSuppress = normalizedHeaders['x-auto-response-suppress']?.toLowerCase()
  if (
    xAutoSuppress &&
    (xAutoSuppress.includes('oof') ||
      xAutoSuppress.includes('all') ||
      xAutoSuppress.includes('autoreply'))
  ) {
    return { isAutoReply: true, reason: `X-Auto-Response-Suppress: ${xAutoSuppress}` }
  }

  if (normalizedHeaders['x-autoreply'] || normalizedHeaders['x-autorespond']) {
    return { isAutoReply: true, reason: 'X-Autoreply header present' }
  }

  const returnPath = normalizedHeaders['return-path']
  if (returnPath === '<>') {
    return { isAutoReply: true, reason: 'Null Return-Path bounce' }
  }

  const lowerFrom = fromEmail.trim().toLowerCase()
  if (lowerFrom.startsWith('mailer-daemon@') || lowerFrom.startsWith('postmaster@')) {
    return { isAutoReply: true, reason: `System sender: ${lowerFrom}` }
  }

  return { isAutoReply: false }
}

export interface ResolveThreadInput {
  inReplyTo?: string | undefined
  references: string[]
  toAddresses: ReadonlyArray<EmailAddressInfo | string>
  workspaceId: string
  hmacSecret: string
  lookupByMessageId: (messageId: string) => Promise<string | null>
  verifyConversationExists: (conversationId: string) => Promise<boolean>
}

export interface ResolveThreadResult {
  conversationId: string
  matchedBy: 'in_reply_to' | 'references' | 'reply_to_token'
}

/**
 * Multi-heuristic email thread resolver:
 * 1. In-Reply-To exact Message-ID lookup
 * 2. References header (newest-to-oldest)
 * 3. Signed `reply+<token>@` subaddress fallback
 */
export async function resolveThreadFromCandidates(
  input: ResolveThreadInput
): Promise<ResolveThreadResult | null> {
  const normalizedInReplyTo = normalizeMessageId(input.inReplyTo)
  if (normalizedInReplyTo) {
    const found = await input.lookupByMessageId(normalizedInReplyTo)
    if (found) return { conversationId: found, matchedBy: 'in_reply_to' }
  }

  for (let i = input.references.length - 1; i >= 0; i -= 1) {
    const refId = normalizeMessageId(input.references[i])
    if (!refId) continue
    const found = await input.lookupByMessageId(refId)
    if (found) return { conversationId: found, matchedBy: 'references' }
  }

  const tokenMatch = verifyReplyToAddress({
    addresses: input.toAddresses,
    secret: input.hmacSecret,
    workspaceId: input.workspaceId
  })
  if (tokenMatch && (await input.verifyConversationExists(tokenMatch.conversationId))) {
    return { conversationId: tokenMatch.conversationId, matchedBy: 'reply_to_token' }
  }

  return null
}
