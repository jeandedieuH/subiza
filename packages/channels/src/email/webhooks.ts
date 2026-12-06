import { createHmac, timingSafeEqual } from 'node:crypto'
import type { EmailWebhookProvider } from '@subiza/shared'
import { simpleParser } from 'mailparser'
import { normalizeMessageId, parseReferencesHeader } from './threading'
import type { EmailAddressInfo, InboundEmailAttachment, NormalizedInboundEmail } from './types'

export interface VerifyInboundWebhookInput {
  provider: EmailWebhookProvider
  headers: Record<string, string | undefined>
  rawBody: string
  parsedBody: unknown
  webhookSecret: string
}

export type VerifyInboundWebhookResult =
  | { ok: true; email: NormalizedInboundEmail }
  | { ok: false; statusCode: 400 | 401; error: string }

function lowerCaseHeaders(headers: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') {
      out[key.toLowerCase()] = value
    }
  }
  return out
}

function safeEqualHexOrBase64(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

function parseSingleAddress(
  raw: string | { email?: string; Email?: string; address?: string; name?: string; Name?: string }
): EmailAddressInfo | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const bracketMatch = /^(?:"?([^"]*)"?\s*)?<([^<>\s]+@[^<>\s]+)>$/.exec(trimmed)
    if (bracketMatch?.[2]) {
      const name = bracketMatch[1]?.trim()
      return { email: bracketMatch[2].toLowerCase(), ...(name ? { name } : {}) }
    }
    if (trimmed.includes('@')) {
      return { email: trimmed.toLowerCase() }
    }
    return null
  }
  const email = (raw.email ?? raw.Email ?? raw.address ?? '').trim().toLowerCase()
  if (!email) return null
  const name = (raw.name ?? raw.Name)?.trim()
  return { email, ...(name ? { name } : {}) }
}

function parseAddressList(value: unknown): EmailAddressInfo[] {
  if (!value) return []
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => parseSingleAddress(part))
      .filter((item): item is EmailAddressInfo => item !== null)
  }
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || (item && typeof item === 'object')
          ? parseSingleAddress(item as string | { email?: string; name?: string })
          : null
      )
      .filter((item): item is EmailAddressInfo => item !== null)
  }
  return []
}

function extractHeaderRecord(rawHeaders: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  if (Array.isArray(rawHeaders)) {
    for (const item of rawHeaders) {
      if (item && typeof item === 'object') {
        if (Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') {
          result[item[0].toLowerCase()] = item[1]
          continue
        }
        const rec = item as { Name?: unknown; name?: unknown; Value?: unknown; value?: unknown }
        const name =
          typeof rec.Name === 'string' ? rec.Name : typeof rec.name === 'string' ? rec.name : null
        const val =
          typeof rec.Value === 'string'
            ? rec.Value
            : typeof rec.value === 'string'
              ? rec.value
              : null
        if (name && val !== null) result[name.toLowerCase()] = val
      }
    }
    return result
  }
  if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (typeof v === 'string') result[k.toLowerCase()] = v
      else if (Array.isArray(v) && typeof v[0] === 'string') result[k.toLowerCase()] = v.join(' ')
    }
  }
  return result
}

const MAX_WEBHOOK_AGE_SECONDS = 300

function isFreshEpochTimestamp(rawTimestamp: string | number | undefined): boolean {
  const num = typeof rawTimestamp === 'number' ? rawTimestamp : Number(rawTimestamp)
  if (!Number.isFinite(num) || num <= 0) return false
  const seconds = num > 1e12 ? Math.floor(num / 1000) : Math.floor(num)
  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - seconds)
  return ageSeconds <= MAX_WEBHOOK_AGE_SECONDS
}

function verifyResendSignature(
  headers: Record<string, string>,
  rawBody: string,
  secret: string
): boolean {
  const svixId = headers['svix-id'] ?? headers['webhook-id']
  const svixTimestamp = headers['svix-timestamp'] ?? headers['webhook-timestamp']
  const svixSignature = headers['svix-signature'] ?? headers['webhook-signature']
  if (!svixId || !svixTimestamp || !svixSignature) return false
  if (!isFreshEpochTimestamp(svixTimestamp)) return false

  const secretBody = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret
  let keyBytes: Buffer
  try {
    keyBytes = secret.startsWith('whsec_')
      ? Buffer.from(secretBody, 'base64')
      : Buffer.from(secretBody, 'utf8')
  } catch {
    keyBytes = Buffer.from(secret, 'utf8')
  }

  const expected = createHmac('sha256', keyBytes)
    .update(`${svixId}.${svixTimestamp}.${rawBody}`, 'utf8')
    .digest('base64')

  const signatures = svixSignature.split(/\s+/)
  return signatures.some((entry) => {
    const [, sig] = entry.split(',')
    return Boolean(sig && safeEqualHexOrBase64(sig, expected))
  })
}

function verifyEmailitSignature(
  headers: Record<string, string>,
  rawBody: string,
  secret: string
): boolean {
  const sigHeader = headers['x-emailit-signature'] ?? headers['x-signature']
  if (!sigHeader) return false
  const timestamp = headers['x-emailit-timestamp'] ?? headers['x-timestamp']
  if (timestamp && !isFreshEpochTimestamp(timestamp)) return false
  const cleaned = sigHeader.replace(/^sha256=/i, '').trim()
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  return safeEqualHexOrBase64(cleaned.toLowerCase(), expected.toLowerCase())
}

function verifyMailgunSignature(body: Record<string, unknown>, secret: string): boolean {
  const sigObj = (
    body.signature && typeof body.signature === 'object'
      ? (body.signature as Record<string, unknown>)
      : body
  ) as Record<string, unknown>
  const timestamp =
    typeof sigObj.timestamp === 'string' ? sigObj.timestamp : String(sigObj.timestamp ?? '')
  const token = typeof sigObj.token === 'string' ? sigObj.token : ''
  const signature = typeof sigObj.signature === 'string' ? sigObj.signature : ''
  if (!timestamp || !token || !signature) return false
  if (!isFreshEpochTimestamp(timestamp)) return false

  const expected = createHmac('sha256', secret).update(`${timestamp}${token}`, 'utf8').digest('hex')
  return safeEqualHexOrBase64(signature.toLowerCase(), expected.toLowerCase())
}

function decodeBase64Attachments(rawAttachments: unknown): InboundEmailAttachment[] {
  if (!Array.isArray(rawAttachments)) return []
  const items: InboundEmailAttachment[] = []
  for (const entry of rawAttachments) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const filename =
      (typeof rec.filename === 'string' && rec.filename) ||
      (typeof rec.Name === 'string' && rec.Name) ||
      'attachment'
    const mimeType =
      (typeof rec.contentType === 'string' && rec.contentType) ||
      (typeof rec.ContentType === 'string' && rec.ContentType) ||
      (typeof rec.content_type === 'string' && rec.content_type) ||
      'application/octet-stream'
    const contentB64 =
      typeof rec.content === 'string'
        ? rec.content
        : typeof rec.Content === 'string'
          ? rec.Content
          : null
    if (!contentB64) continue
    items.push({
      filename,
      mimeType,
      content: new Uint8Array(Buffer.from(contentB64, 'base64')),
      ...(typeof rec.contentId === 'string'
        ? { contentId: rec.contentId }
        : typeof rec.ContentID === 'string'
          ? { contentId: rec.ContentID }
          : {})
    })
  }
  return items
}

export async function verifyAndParseInboundWebhook({
  provider,
  headers,
  rawBody,
  parsedBody,
  webhookSecret
}: VerifyInboundWebhookInput): Promise<VerifyInboundWebhookResult> {
  const h = lowerCaseHeaders(headers)
  const bodyObj =
    parsedBody && typeof parsedBody === 'object' ? (parsedBody as Record<string, unknown>) : null
  if (!bodyObj) {
    return { ok: false, statusCode: 400, error: 'Invalid webhook payload' }
  }

  if (provider === 'resend') {
    if (!verifyResendSignature(h, rawBody, webhookSecret)) {
      return { ok: false, statusCode: 401, error: 'Invalid Resend webhook signature' }
    }
    const data =
      bodyObj.data && typeof bodyObj.data === 'object'
        ? (bodyObj.data as Record<string, unknown>)
        : bodyObj
    const mailHeaders = extractHeaderRecord(data.headers)
    const fromList = parseAddressList(data.from)
    const from = fromList[0]
    if (!from) return { ok: false, statusCode: 400, error: 'Missing sender address' }

    const messageId =
      normalizeMessageId(
        (typeof data.message_id === 'string' ? data.message_id : undefined) ??
          mailHeaders['message-id']
      ) ?? `<resend-${crypto.randomUUID()}@subiza.local>`

    return {
      ok: true,
      email: {
        provider: 'resend',
        messageId,
        inReplyTo: normalizeMessageId(mailHeaders['in-reply-to']) ?? undefined,
        references: parseReferencesHeader(mailHeaders.references),
        from,
        to: parseAddressList(data.to),
        cc: parseAddressList(data.cc),
        replyTo: parseAddressList(data.reply_to),
        subject: typeof data.subject === 'string' ? data.subject : '(No subject)',
        textBody: typeof data.text === 'string' ? data.text : undefined,
        htmlBody: typeof data.html === 'string' ? data.html : undefined,
        headers: mailHeaders,
        attachments: decodeBase64Attachments(data.attachments),
        receivedAt: new Date()
      }
    }
  }

  if (provider === 'postmark') {
    const providedToken = h['x-postmark-webhook-token'] ?? h['x-webhook-secret'] ?? ''
    if (!providedToken || !safeEqualHexOrBase64(providedToken, webhookSecret)) {
      return { ok: false, statusCode: 401, error: 'Invalid Postmark webhook secret' }
    }

    const mailHeaders = extractHeaderRecord(bodyObj.Headers)
    const from =
      parseSingleAddress(
        (bodyObj.FromFull as { Email?: string; Name?: string }) ?? String(bodyObj.From ?? '')
      ) ?? null
    if (!from) return { ok: false, statusCode: 400, error: 'Missing sender address' }

    const messageId =
      normalizeMessageId(
        (typeof bodyObj.MessageID === 'string' ? `<${bodyObj.MessageID}@postmark>` : undefined) ??
          mailHeaders['message-id']
      ) ?? `<postmark-${crypto.randomUUID()}@subiza.local>`

    return {
      ok: true,
      email: {
        provider: 'postmark',
        messageId: normalizeMessageId(mailHeaders['message-id']) ?? messageId,
        inReplyTo: normalizeMessageId(mailHeaders['in-reply-to']) ?? undefined,
        references: parseReferencesHeader(mailHeaders.references),
        from,
        to: parseAddressList(bodyObj.ToFull ?? bodyObj.To),
        cc: parseAddressList(bodyObj.CcFull ?? bodyObj.Cc),
        replyTo: parseAddressList(bodyObj.ReplyTo),
        subject: typeof bodyObj.Subject === 'string' ? bodyObj.Subject : '(No subject)',
        textBody: typeof bodyObj.TextBody === 'string' ? bodyObj.TextBody : undefined,
        htmlBody: typeof bodyObj.HtmlBody === 'string' ? bodyObj.HtmlBody : undefined,
        headers: mailHeaders,
        attachments: decodeBase64Attachments(bodyObj.Attachments),
        receivedAt: new Date()
      }
    }
  }

  if (provider === 'mailgun') {
    if (!verifyMailgunSignature(bodyObj, webhookSecret)) {
      return { ok: false, statusCode: 401, error: 'Invalid Mailgun webhook signature' }
    }
    const eventData =
      bodyObj['event-data'] && typeof bodyObj['event-data'] === 'object'
        ? (bodyObj['event-data'] as Record<string, unknown>)
        : bodyObj
    const mailHeaders = extractHeaderRecord(eventData['message-headers'])
    const from = parseSingleAddress(
      String(eventData.sender ?? eventData.from ?? eventData.From ?? '')
    )
    if (!from) return { ok: false, statusCode: 400, error: 'Missing sender address' }

    const messageId =
      normalizeMessageId(
        (typeof eventData['Message-Id'] === 'string' ? eventData['Message-Id'] : undefined) ??
          mailHeaders['message-id']
      ) ?? `<mailgun-${crypto.randomUUID()}@subiza.local>`

    return {
      ok: true,
      email: {
        provider: 'mailgun',
        messageId,
        inReplyTo:
          normalizeMessageId(
            (typeof eventData['In-Reply-To'] === 'string' ? eventData['In-Reply-To'] : undefined) ??
              mailHeaders['in-reply-to']
          ) ?? undefined,
        references: parseReferencesHeader(
          (typeof eventData.References === 'string' ? eventData.References : undefined) ??
            mailHeaders.references
        ),
        from,
        to: parseAddressList(eventData.recipient ?? eventData.To),
        cc: parseAddressList(eventData.Cc),
        subject: typeof eventData.subject === 'string' ? eventData.subject : '(No subject)',
        textBody: typeof eventData['body-plain'] === 'string' ? eventData['body-plain'] : undefined,
        htmlBody: typeof eventData['body-html'] === 'string' ? eventData['body-html'] : undefined,
        headers: mailHeaders,
        attachments: [],
        receivedAt: new Date()
      }
    }
  }

  if (provider === 'ses') {
    const providedSecret = h['x-ses-webhook-secret'] ?? h['x-webhook-secret'] ?? ''
    if (!providedSecret || !safeEqualHexOrBase64(providedSecret, webhookSecret)) {
      return { ok: false, statusCode: 401, error: 'Invalid SES webhook secret' }
    }

    // SES SNS Notification wraps JSON inside `Message`
    let sesPayload: Record<string, unknown> = bodyObj
    if (typeof bodyObj.Message === 'string') {
      try {
        sesPayload = JSON.parse(bodyObj.Message) as Record<string, unknown>
      } catch {
        return { ok: false, statusCode: 400, error: 'Malformed SES SNS Message JSON' }
      }
    }

    if (typeof sesPayload.content === 'string') {
      const parsed = await simpleParser(Buffer.from(sesPayload.content, 'base64'))
      const fromAddr = parsed.from?.value[0]?.address
      if (!fromAddr) return { ok: false, statusCode: 400, error: 'Missing sender in SES MIME' }
      const rawHeaders: Record<string, string> = {}
      parsed.headers.forEach((val, key) => {
        if (typeof val === 'string') rawHeaders[key.toLowerCase()] = val
      })
      return {
        ok: true,
        email: {
          provider: 'ses',
          messageId:
            normalizeMessageId(parsed.messageId) ?? `<ses-${crypto.randomUUID()}@subiza.local>`,
          inReplyTo: normalizeMessageId(parsed.inReplyTo) ?? undefined,
          references: parseReferencesHeader(parsed.references),
          from: {
            email: fromAddr.toLowerCase(),
            ...(parsed.from?.value[0]?.name ? { name: parsed.from.value[0].name } : {})
          },
          to: parseAddressList(
            parsed.to && !Array.isArray(parsed.to)
              ? parsed.to.value.map((v) => ({ email: v.address ?? '', name: v.name }))
              : []
          ),
          cc: parseAddressList(
            parsed.cc && !Array.isArray(parsed.cc)
              ? parsed.cc.value.map((v) => ({ email: v.address ?? '', name: v.name }))
              : []
          ),
          subject: parsed.subject ?? '(No subject)',
          textBody: parsed.text ?? undefined,
          htmlBody: typeof parsed.html === 'string' ? parsed.html : undefined,
          headers: rawHeaders,
          attachments: parsed.attachments.map((att) => ({
            filename: att.filename ?? 'attachment',
            mimeType: att.contentType,
            content: new Uint8Array(att.content),
            ...(att.contentId ? { contentId: att.contentId } : {})
          })),
          receivedAt: parsed.date ?? new Date()
        }
      }
    }

    const mail =
      sesPayload.mail && typeof sesPayload.mail === 'object'
        ? (sesPayload.mail as Record<string, unknown>)
        : sesPayload
    const commonHeaders =
      mail.commonHeaders && typeof mail.commonHeaders === 'object'
        ? (mail.commonHeaders as Record<string, unknown>)
        : {}
    const mailHeaders = extractHeaderRecord(mail.headers)
    const from = parseAddressList(commonHeaders.from ?? mail.source)[0]
    if (!from) return { ok: false, statusCode: 400, error: 'Missing SES sender address' }

    const messageId =
      normalizeMessageId(
        (typeof commonHeaders.messageId === 'string' ? commonHeaders.messageId : undefined) ??
          mailHeaders['message-id']
      ) ?? `<ses-${crypto.randomUUID()}@subiza.local>`

    return {
      ok: true,
      email: {
        provider: 'ses',
        messageId,
        inReplyTo: normalizeMessageId(mailHeaders['in-reply-to']) ?? undefined,
        references: parseReferencesHeader(mailHeaders.references),
        from,
        to: parseAddressList(commonHeaders.to ?? mail.destination),
        cc: parseAddressList(commonHeaders.cc),
        subject: typeof commonHeaders.subject === 'string' ? commonHeaders.subject : '(No subject)',
        textBody: typeof sesPayload.text === 'string' ? sesPayload.text : undefined,
        htmlBody: typeof sesPayload.html === 'string' ? sesPayload.html : undefined,
        headers: mailHeaders,
        attachments: decodeBase64Attachments(sesPayload.attachments),
        receivedAt: new Date()
      }
    }
  }

  // Emailit inbound webhook
  if (!verifyEmailitSignature(h, rawBody, webhookSecret)) {
    return { ok: false, statusCode: 401, error: 'Invalid Emailit webhook signature' }
  }
  const mailHeaders = extractHeaderRecord(bodyObj.headers)
  const from = parseAddressList(bodyObj.from)[0]
  if (!from) return { ok: false, statusCode: 400, error: 'Missing Emailit sender address' }

  const messageId =
    normalizeMessageId(
      (typeof bodyObj.message_id === 'string' ? bodyObj.message_id : undefined) ??
        mailHeaders['message-id']
    ) ?? `<emailit-${crypto.randomUUID()}@subiza.local>`

  return {
    ok: true,
    email: {
      provider: 'emailit',
      messageId,
      inReplyTo: normalizeMessageId(mailHeaders['in-reply-to']) ?? undefined,
      references: parseReferencesHeader(mailHeaders.references),
      from,
      to: parseAddressList(bodyObj.to),
      cc: parseAddressList(bodyObj.cc),
      replyTo: parseAddressList(bodyObj.reply_to),
      subject: typeof bodyObj.subject === 'string' ? bodyObj.subject : '(No subject)',
      textBody: typeof bodyObj.text === 'string' ? bodyObj.text : undefined,
      htmlBody: typeof bodyObj.html === 'string' ? bodyObj.html : undefined,
      headers: mailHeaders,
      attachments: decodeBase64Attachments(bodyObj.attachments),
      receivedAt: new Date()
    }
  }
}
