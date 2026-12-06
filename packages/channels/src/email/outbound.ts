import { createSsrfSafeFetch } from '@subiza/auth'
import nodemailer from 'nodemailer'
import type {
  EmailAddressInfo,
  EmailImapSmtpConnectionConfig,
  EmailWebhookConnectionConfig,
  OutboundEmailPayload,
  OutboundEmailResult
} from './types'

function getSafeOutboundEmailFetch(): typeof fetch {
  return createSsrfSafeFetch({
    allowlist: process.env.SUBIZA_SSRF_ALLOWLIST,
    maxRedirects: 0
  }) as typeof fetch
}

export function generateRfcMessageId(domain: string): string {
  const cleanDomain = domain.trim().replace(/^@/, '').toLowerCase() || 'subiza.local'
  return `<${crypto.randomUUID()}@${cleanDomain}>`
}

function formatAddress(addr: EmailAddressInfo): string {
  if (!addr.name) return addr.email
  const safeName = addr.name.replace(/["\r\n]/g, '')
  return `"${safeName}" <${addr.email}>`
}

export interface SystemSmtpEmailInput {
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUser?: string | undefined
  smtpPass?: string | undefined
  from: string
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string | undefined
}

export async function sendSystemSmtpEmail(input: SystemSmtpEmailInput): Promise<void> {
  const transport = nodemailer.createTransport({
    host: input.smtpHost,
    port: input.smtpPort,
    secure: input.smtpSecure,
    ...(input.smtpUser && input.smtpPass
      ? {
          auth: {
            user: input.smtpUser,
            pass: input.smtpPass
          }
        }
      : {})
  })
  await transport.sendMail({
    from: input.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    ...(input.replyTo ? { replyTo: input.replyTo } : {})
  })
}

export interface SystemResendEmailInput {
  apiKey: string
  from: string
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string | undefined
  apiBaseUrl?: string | undefined
  fetchImpl?: typeof fetch | undefined
}

export async function sendSystemResendEmail(input: SystemResendEmailInput): Promise<void> {
  const endpoint = input.apiBaseUrl ?? 'https://api.resend.com/emails'
  const fetchFn = input.fetchImpl ?? getSafeOutboundEmailFetch()
  const res = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: input.from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
      ...(input.replyTo ? { reply_to: input.replyTo } : {})
    })
  })
  if (!res.ok) {
    throw new Error(`Resend API error (${res.status}): ${await res.text()}`)
  }
}

export async function sendViaSmtp(
  config: Pick<
    EmailImapSmtpConnectionConfig,
    | 'fromEmail'
    | 'fromName'
    | 'replyDomain'
    | 'smtpHost'
    | 'smtpPort'
    | 'smtpSecure'
    | 'smtpUser'
    | 'smtpPass'
    | 'smtpAccessToken'
  >,
  payload: OutboundEmailPayload
): Promise<OutboundEmailResult> {
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: config.smtpAccessToken
      ? {
          type: 'OAuth2',
          user: config.smtpUser,
          accessToken: config.smtpAccessToken
        }
      : {
          user: config.smtpUser,
          pass: config.smtpPass
        }
  })

  const messageId = payload.messageId ?? generateRfcMessageId(config.replyDomain)
  const headers: Record<string, string> = {}
  if (payload.inReplyTo) headers['In-Reply-To'] = payload.inReplyTo
  if (payload.references && payload.references.length > 0) {
    headers.References = payload.references.join(' ')
  }

  const info = await transport.sendMail({
    from: formatAddress({ email: config.fromEmail, name: config.fromName }),
    to: payload.to.map(formatAddress),
    ...(payload.cc && payload.cc.length > 0 ? { cc: payload.cc.map(formatAddress) } : {}),
    ...(payload.bcc && payload.bcc.length > 0 ? { bcc: payload.bcc.map(formatAddress) } : {}),
    replyTo: payload.replyTo,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
    messageId,
    headers,
    ...(payload.attachments && payload.attachments.length > 0
      ? {
          attachments: payload.attachments.map((att) => ({
            filename: att.filename,
            content: Buffer.from(att.content),
            contentType: att.mimeType
          }))
        }
      : {})
  })

  return {
    messageId,
    providerMessageId: info.messageId
  }
}

export async function sendViaWebhookApi(
  config: EmailWebhookConnectionConfig,
  payload: OutboundEmailPayload
): Promise<OutboundEmailResult> {
  const messageId = payload.messageId ?? generateRfcMessageId(config.replyDomain)
  const fromFormatted = formatAddress({ email: config.fromEmail, name: config.fromName })
  const headers: Record<string, string> = {
    'Message-ID': messageId
  }
  if (payload.inReplyTo) headers['In-Reply-To'] = payload.inReplyTo
  if (payload.references && payload.references.length > 0) {
    headers.References = payload.references.join(' ')
  }

  const fetchFn = getSafeOutboundEmailFetch()

  if (config.webhookProvider === 'resend') {
    const endpoint = config.apiBaseUrl ?? 'https://api.resend.com/emails'
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromFormatted,
        to: payload.to.map(formatAddress),
        ...(payload.cc && payload.cc.length > 0 ? { cc: payload.cc.map(formatAddress) } : {}),
        ...(payload.bcc && payload.bcc.length > 0 ? { bcc: payload.bcc.map(formatAddress) } : {}),
        reply_to: payload.replyTo,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        headers,
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              attachments: payload.attachments.map((att) => ({
                filename: att.filename,
                content: Buffer.from(att.content).toString('base64')
              }))
            }
          : {})
      })
    })
    if (!res.ok) {
      throw new Error(`Resend API error (${res.status}): ${await res.text()}`)
    }
    const json = (await res.json()) as { id?: string }
    return { messageId, providerMessageId: json.id }
  }

  if (config.webhookProvider === 'postmark') {
    const endpoint = config.apiBaseUrl ?? 'https://api.postmarkapp.com/email'
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'X-Postmark-Server-Token': config.apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        From: fromFormatted,
        To: payload.to.map(formatAddress).join(', '),
        ...(payload.cc && payload.cc.length > 0
          ? { Cc: payload.cc.map(formatAddress).join(', ') }
          : {}),
        ...(payload.bcc && payload.bcc.length > 0
          ? { Bcc: payload.bcc.map(formatAddress).join(', ') }
          : {}),
        ReplyTo: payload.replyTo,
        Subject: payload.subject,
        HtmlBody: payload.html,
        TextBody: payload.text,
        Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })),
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              Attachments: payload.attachments.map((att) => ({
                Name: att.filename,
                Content: Buffer.from(att.content).toString('base64'),
                ContentType: att.mimeType
              }))
            }
          : {})
      })
    })
    if (!res.ok) {
      throw new Error(`Postmark API error (${res.status}): ${await res.text()}`)
    }
    const json = (await res.json()) as { MessageID?: string }
    return { messageId, providerMessageId: json.MessageID }
  }

  if (config.webhookProvider === 'mailgun') {
    const domain = config.mailgunDomain ?? config.replyDomain
    const baseUrl = (config.apiBaseUrl ?? 'https://api.mailgun.net/v3').replace(/\/+$/, '')
    const endpoint = `${baseUrl}/${encodeURIComponent(domain)}/messages`
    const form = new FormData()
    form.set('from', fromFormatted)
    for (const recipient of payload.to) form.append('to', formatAddress(recipient))
    for (const cc of payload.cc ?? []) form.append('cc', formatAddress(cc))
    for (const bcc of payload.bcc ?? []) form.append('bcc', formatAddress(bcc))
    form.set('h:Reply-To', payload.replyTo)
    form.set('subject', payload.subject)
    form.set('html', payload.html)
    form.set('text', payload.text)
    for (const [k, v] of Object.entries(headers)) {
      form.set(`h:${k}`, v)
    }
    for (const att of payload.attachments ?? []) {
      const buf = att.content.buffer.slice(
        att.content.byteOffset,
        att.content.byteOffset + att.content.byteLength
      ) as ArrayBuffer
      form.append('attachment', new Blob([buf], { type: att.mimeType }), att.filename)
    }
    const authToken = Buffer.from(`api:${config.apiKey}`).toString('base64')
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { Authorization: `Basic ${authToken}` },
      body: form
    })
    if (!res.ok) {
      throw new Error(`Mailgun API error (${res.status}): ${await res.text()}`)
    }
    const json = (await res.json()) as { id?: string }
    return { messageId, providerMessageId: json.id }
  }

  if (config.webhookProvider === 'emailit') {
    const endpoint = config.apiBaseUrl ?? 'https://api.emailit.com/v1/emails'
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromFormatted,
        to: payload.to.map(formatAddress).join(', '),
        ...(payload.cc && payload.cc.length > 0 ? { cc: payload.cc.map(formatAddress) } : {}),
        ...(payload.bcc && payload.bcc.length > 0 ? { bcc: payload.bcc.map(formatAddress) } : {}),
        reply_to: payload.replyTo,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
        headers,
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              attachments: payload.attachments.map((att) => ({
                filename: att.filename,
                content: Buffer.from(att.content).toString('base64'),
                content_type: att.mimeType
              }))
            }
          : {})
      })
    })
    if (!res.ok) {
      throw new Error(`Emailit API error (${res.status}): ${await res.text()}`)
    }
    const json = (await res.json()) as { id?: string }
    return { messageId, providerMessageId: json.id }
  }

  // SES HTTP endpoint override or custom relay
  if (!config.apiBaseUrl) {
    throw new Error('SES outbound requires apiBaseUrl relay or use SMTP connection mode')
  }
  const res = await fetchFn(config.apiBaseUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: fromFormatted,
      to: payload.to.map(formatAddress),
      cc: payload.cc?.map(formatAddress) ?? [],
      bcc: payload.bcc?.map(formatAddress) ?? [],
      replyTo: payload.replyTo,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      headers
    })
  })
  if (!res.ok) {
    throw new Error(`SES relay API error (${res.status}): ${await res.text()}`)
  }
  const json = (await res.json()) as { messageId?: string }
  return { messageId, providerMessageId: json.messageId }
}
