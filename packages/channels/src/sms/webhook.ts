import { createHmac, timingSafeEqual } from 'node:crypto'
import type { TwilioInboundSms, TwilioStatusUpdate } from './types'

/** Implements Twilio's webhook signature algorithm for application/x-www-form-urlencoded payloads. */
export function verifyTwilioSignature({
  authToken,
  url,
  params,
  signatureHeader
}: {
  authToken: string
  url: string
  params: Record<string, string>
  signatureHeader: string | null
}): boolean {
  if (!authToken || !signatureHeader) return false
  let data = url
  for (const key of Object.keys(params).sort()) {
    data += key + (params[key] ?? '')
  }
  const expected = createHmac('sha1', authToken).update(data, 'utf8').digest('base64')
  const a = Buffer.from(expected)
  const b = Buffer.from(signatureHeader)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function parseFormEncodedBody(rawBody: string): Record<string, string> {
  const result: Record<string, string> = {}
  new URLSearchParams(rawBody).forEach((value, key) => {
    result[key] = value
  })
  return result
}

/** Normalizes inbound Twilio SMS webhooks including up to ten media attachments. */
export function parseTwilioInboundSms(params: Record<string, string>): TwilioInboundSms | null {
  if (!params.MessageSid || !params.From || !params.To) return null
  const mediaCount = Number.parseInt(params.NumMedia ?? '0', 10)
  const media: TwilioInboundSms['media'] = []
  for (
    let index = 0;
    index < Math.min(Number.isFinite(mediaCount) ? mediaCount : 0, 10);
    index += 1
  ) {
    const url = params[`MediaUrl${index}`]
    if (!url) continue
    media.push({ url, contentType: params[`MediaContentType${index}`] })
  }
  return {
    externalMessageId: params.MessageSid,
    from: params.From,
    to: params.To,
    text: params.Body ?? '',
    media,
    receivedAt: new Date()
  }
}

export function parseTwilioStatusCallback(
  params: Record<string, string>
): TwilioStatusUpdate | null {
  const sid = params.MessageSid ?? params.SmsSid
  const status = params.MessageStatus ?? params.SmsStatus
  if (!sid || !status) return null
  if (!['queued', 'sent', 'delivered', 'failed', 'undelivered'].includes(status)) return null
  return {
    externalMessageId: sid,
    status: status as TwilioStatusUpdate['status'],
    errorCode: params.ErrorCode,
    timestamp: new Date()
  }
}
