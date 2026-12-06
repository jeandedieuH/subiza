import { createHmac, timingSafeEqual } from 'node:crypto'
import type {
  MetaChannelProvider,
  MetaInboundAttachment,
  MetaInboundMessage,
  MetaStatusUpdate,
  MetaWebhookPayload
} from './types'

/** Verifies Meta's `X-Hub-Signature-256` HMAC over the exact raw request body. */
export function verifyMetaSignature({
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

function toDate(ms: unknown): Date {
  const value = Number(ms)
  return new Date(Number.isFinite(value) && value > 0 ? value : Date.now())
}

function normalizeAttachments(value: unknown): MetaInboundAttachment[] {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => asRecord(entry))
    .map((entry) => {
      const payload = asRecord(entry.payload)
      return {
        type: typeof entry.type === 'string' ? entry.type : 'file',
        url: typeof payload.url === 'string' ? payload.url : undefined,
        payloadId: typeof payload.id === 'string' ? payload.id : undefined,
        mimeType: typeof payload.mime_type === 'string' ? payload.mime_type : undefined,
        filename: typeof payload.filename === 'string' ? payload.filename : undefined
      }
    })
}

/** Normalizes Messenger/Instagram messaging webhook entries, including quote and story metadata. */
export function parseMetaWebhookPayload({
  payload,
  provider
}: {
  payload: unknown
  provider: MetaChannelProvider
}): MetaWebhookPayload {
  const root = asRecord(payload)
  const entries = Array.isArray(root.entry) ? root.entry : []
  const messages: MetaInboundMessage[] = []
  const statuses: MetaStatusUpdate[] = []

  for (const entryRaw of entries) {
    const entry = asRecord(entryRaw)
    const messagingEvents = Array.isArray(entry.messaging) ? entry.messaging : []

    for (const eventRaw of messagingEvents) {
      const event = asRecord(eventRaw)
      const sender = asRecord(event.sender)
      const recipient = asRecord(event.recipient)
      const senderId = typeof sender.id === 'string' ? sender.id : ''
      const recipientId = typeof recipient.id === 'string' ? recipient.id : ''
      const timestamp = toDate(event.timestamp)

      const message = asRecord(event.message)
      if (typeof message.mid === 'string') {
        const replyTo = asRecord(message.reply_to)
        const attachments = normalizeAttachments(message.attachments)
        const story = asRecord(message.story)
        messages.push({
          provider,
          externalMessageId: message.mid,
          senderId,
          recipientId,
          text: typeof message.text === 'string' ? message.text : undefined,
          attachments,
          timestamp,
          replyToExternalMessageId:
            typeof replyTo.mid === 'string'
              ? replyTo.mid
              : typeof asRecord(replyTo.message).mid === 'string'
                ? String(asRecord(replyTo.message).mid)
                : undefined,
          storyId:
            typeof message.story_id === 'string'
              ? message.story_id
              : typeof story.id === 'string'
                ? story.id
                : undefined,
          isStoryMention: attachments.some((att) => att.type === 'story_mention'),
          isEcho: message.is_echo === true
        })
        continue
      }

      const delivery = asRecord(event.delivery)
      for (const mid of Array.isArray(delivery.mids) ? delivery.mids : []) {
        if (typeof mid === 'string') {
          statuses.push({ provider, externalMessageId: mid, status: 'delivered', timestamp })
        }
      }

      const read = asRecord(event.read)
      if (typeof read.mid === 'string') {
        statuses.push({ provider, externalMessageId: read.mid, status: 'read', timestamp })
      }
    }
  }

  return { messages, statuses }
}
