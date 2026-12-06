import { createHmac, timingSafeEqual } from 'node:crypto'
import type { NormalizedInboundWhatsAppMessage, WhatsAppWebhookPayload } from './types'

export function verifyWhatsAppSignature({
  appSecret,
  rawBody,
  signatureHeader
}: {
  appSecret: string
  rawBody: string
  signatureHeader: string | null
}): boolean {
  if (!appSecret || !signatureHeader?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  const actual = signatureHeader.slice('sha256='.length)
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function mediaFrom(message: Record<string, unknown>, type: string) {
  const media = asRecord(message[type])
  if (typeof media.id !== 'string') return undefined
  return {
    id: media.id,
    mimeType: typeof media.mime_type === 'string' ? media.mime_type : undefined,
    sha256: typeof media.sha256 === 'string' ? media.sha256 : undefined,
    filename: typeof media.filename === 'string' ? media.filename : undefined,
    caption: typeof media.caption === 'string' ? media.caption : undefined
  }
}

/** Normalizes Meta's nested Cloud API webhook shape while ignoring account/status noise. */
export function parseWhatsAppWebhookPayload(payload: unknown): WhatsAppWebhookPayload {
  const root = asRecord(payload)
  const entries = Array.isArray(root.entry) ? root.entry : []
  const messages: NormalizedInboundWhatsAppMessage[] = []
  const statuses: WhatsAppWebhookPayload['statuses'] = []

  for (const entryRaw of entries) {
    for (const changeRaw of Array.isArray(asRecord(entryRaw).changes)
      ? (asRecord(entryRaw).changes as unknown[])
      : []) {
      const value = asRecord(asRecord(changeRaw).value)
      for (const msgRaw of Array.isArray(value.messages) ? (value.messages as unknown[]) : []) {
        const msg = asRecord(msgRaw)
        if (typeof msg.id !== 'string' || typeof msg.from !== 'string') continue
        const type = typeof msg.type === 'string' ? msg.type : 'unknown'
        const text = type === 'text' ? asRecord(msg.text).body : undefined
        const seconds = Number(msg.timestamp ?? 0)
        const context = asRecord(msg.context)
        messages.push({
          waMessageId: msg.id,
          from: msg.from,
          type,
          text: typeof text === 'string' ? text : undefined,
          media: ['image', 'document', 'audio', 'video'].includes(type)
            ? mediaFrom(msg, type)
            : undefined,
          timestamp: new Date(Number.isFinite(seconds) ? seconds * 1000 : Date.now()),
          replyToMessageId: typeof context.id === 'string' ? context.id : undefined
        })
      }
      for (const statusRaw of Array.isArray(value.statuses) ? (value.statuses as unknown[]) : []) {
        const status = asRecord(statusRaw)
        if (typeof status.id !== 'string' || typeof status.status !== 'string') continue
        const seconds = Number(status.timestamp ?? 0)
        statuses.push({
          waMessageId: status.id,
          status: status.status,
          timestamp: new Date(Number.isFinite(seconds) ? seconds * 1000 : Date.now())
        })
      }
    }
  }
  return { messages, statuses }
}
