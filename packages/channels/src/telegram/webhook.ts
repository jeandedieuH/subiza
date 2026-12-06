import { timingSafeEqual } from 'node:crypto'
import type { TelegramInboundMessage } from './types'

/** Telegram authenticates webhooks with a pre-shared secret token header. */
export function verifyTelegramSecretToken({
  expectedSecret,
  headerValue
}: {
  expectedSecret: string
  headerValue: string | null
}): boolean {
  if (!expectedSecret || !headerValue) return false
  const a = Buffer.from(expectedSecret)
  const b = Buffer.from(headerValue)
  return a.length === b.length && timingSafeEqual(a, b)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function senderName(from: Record<string, unknown>): string | undefined {
  const parts = [from.first_name, from.last_name].filter(
    (v): v is string => typeof v === 'string' && v.length > 0
  )
  return parts.length > 0 ? parts.join(' ') : undefined
}

/** Normalizes Telegram Bot API updates into a provider-neutral inbound message shape. */
export function parseTelegramWebhookPayload(payload: unknown): TelegramInboundMessage[] {
  const root = asRecord(payload)
  const messages: TelegramInboundMessage[] = []
  const msg = asRecord(root.message ?? root.edited_message ?? root.channel_post)
  if (typeof msg.message_id !== 'number' && typeof msg.message_id !== 'string') return messages

  const chat = asRecord(msg.chat)
  const from = asRecord(msg.from)
  const reply = asRecord(msg.reply_to_message)
  const attachments: TelegramInboundMessage['attachments'] = []

  const document = asRecord(msg.document)
  if (typeof document.file_id === 'string') {
    attachments.push({
      type: 'document',
      fileId: document.file_id,
      filename: typeof document.file_name === 'string' ? document.file_name : undefined,
      mimeType: typeof document.mime_type === 'string' ? document.mime_type : undefined,
      fileSize: typeof document.file_size === 'number' ? document.file_size : undefined
    })
  }
  for (const key of ['video', 'audio', 'voice'] as const) {
    const media = asRecord(msg[key])
    if (typeof media.file_id === 'string') {
      attachments.push({
        type: key,
        fileId: media.file_id,
        mimeType: typeof media.mime_type === 'string' ? media.mime_type : undefined,
        fileSize: typeof media.file_size === 'number' ? media.file_size : undefined
      })
    }
  }
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = asRecord(msg.photo[msg.photo.length - 1])
    if (typeof largest.file_id === 'string') {
      attachments.push({
        type: 'photo',
        fileId: largest.file_id,
        fileSize: typeof largest.file_size === 'number' ? largest.file_size : undefined
      })
    }
  }

  const timestampSeconds = Number(msg.date ?? 0)
  messages.push({
    externalMessageId: String(msg.message_id),
    chatId: String(chat.id ?? ''),
    senderId: String(from.id ?? chat.id ?? ''),
    senderName: senderName(from),
    username: typeof from.username === 'string' ? from.username : undefined,
    text:
      typeof msg.text === 'string'
        ? msg.text
        : typeof msg.caption === 'string'
          ? msg.caption
          : undefined,
    attachments,
    timestamp: new Date(Number.isFinite(timestampSeconds) ? timestampSeconds * 1000 : Date.now()),
    replyToExternalMessageId:
      typeof reply.message_id === 'number' || typeof reply.message_id === 'string'
        ? String(reply.message_id)
        : undefined
  })
  return messages
}
