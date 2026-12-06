import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { normalizeMessageId, parseReferencesHeader } from './threading'
import type {
  EmailAddressInfo,
  EmailImapSmtpConnectionConfig,
  NormalizedInboundEmail
} from './types'

export interface ImapMailboxLock {
  release(): void
}

export interface ImapMessageChunk {
  uid: number
  source: Buffer | Uint8Array
}

export interface ImapClientLike {
  mailbox: { uidValidity?: number | bigint } | false
  connect(): Promise<void>
  logout(): Promise<void>
  getMailboxLock(path: string): Promise<ImapMailboxLock>
  fetch(
    range: string,
    query: { uid?: boolean; source?: boolean },
    options?: { uid?: boolean }
  ): AsyncIterable<ImapMessageChunk>
}

export interface ImapPollState {
  uidValidity?: number | undefined
  lastUid?: number | undefined
}

export interface ImapConnectionTarget {
  connectionId: string
  workspaceId: string
  config: EmailImapSmtpConnectionConfig
  state: ImapPollState
}

export interface ImapWorkerLogger {
  info(obj: Record<string, unknown>, msg: string): void
  warn(obj: Record<string, unknown>, msg: string): void
  error(obj: Record<string, unknown>, msg: string): void
}

export interface ImapPollingWorkerOptions {
  loadTargets: () => Promise<ImapConnectionTarget[]>
  saveState: (input: {
    connectionId: string
    workspaceId: string
    uidValidity: number
    lastUid: number
  }) => Promise<void>
  onEmail: (input: { workspaceId: string; email: NormalizedInboundEmail }) => Promise<void>
  createClient?: (config: EmailImapSmtpConnectionConfig) => ImapClientLike
  logger?: ImapWorkerLogger
  intervalMs?: number
}

function createDefaultImapClient(config: EmailImapSmtpConnectionConfig): ImapClientLike {
  return new ImapFlow({
    host: config.imapHost,
    port: config.imapPort,
    secure: config.imapSecure,
    auth: config.imapAccessToken
      ? {
          user: config.imapUser,
          accessToken: config.imapAccessToken
        }
      : {
          user: config.imapUser,
          pass: config.imapPass
        },
    logger: false
  }) as unknown as ImapClientLike
}

function mapAddressGroup(
  group: { value?: Array<{ address?: string | undefined; name?: string | undefined }> } | undefined
): EmailAddressInfo[] {
  if (!group?.value) return []
  const result: EmailAddressInfo[] = []
  for (const item of group.value) {
    if (!item.address) continue
    result.push({
      email: item.address.toLowerCase(),
      ...(item.name ? { name: item.name } : {})
    })
  }
  return result
}

export async function parseRawMimeMessage(
  source: Buffer | Uint8Array
): Promise<NormalizedInboundEmail | null> {
  const parsed = await simpleParser(Buffer.from(source))
  const from = mapAddressGroup(parsed.from)[0]
  if (!from) return null

  const rawHeaders: Record<string, string> = {}
  parsed.headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase()
    if (typeof value === 'string') {
      rawHeaders[lowerKey] = value
    } else if (
      value &&
      typeof value === 'object' &&
      'text' in value &&
      typeof (value as { text?: unknown }).text === 'string'
    ) {
      rawHeaders[lowerKey] = (value as { text: string }).text
    }
  })

  const toList = Array.isArray(parsed.to)
    ? parsed.to.flatMap((g) => mapAddressGroup(g))
    : mapAddressGroup(parsed.to)
  const ccList = Array.isArray(parsed.cc)
    ? parsed.cc.flatMap((g) => mapAddressGroup(g))
    : mapAddressGroup(parsed.cc)
  const replyToList = Array.isArray(parsed.replyTo)
    ? parsed.replyTo.flatMap((g) => mapAddressGroup(g))
    : mapAddressGroup(parsed.replyTo)

  return {
    provider: 'imap',
    messageId: normalizeMessageId(parsed.messageId) ?? `<imap-${crypto.randomUUID()}@subiza.local>`,
    inReplyTo: normalizeMessageId(parsed.inReplyTo) ?? undefined,
    references: parseReferencesHeader(parsed.references),
    from,
    to: toList,
    cc: ccList,
    replyTo: replyToList,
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

export class ImapPollingWorker {
  private readonly options: ImapPollingWorkerOptions
  private readonly createClient: (config: EmailImapSmtpConnectionConfig) => ImapClientLike
  private timer: ReturnType<typeof setInterval> | null = null
  private isPolling = false

  constructor(options: ImapPollingWorkerOptions) {
    this.options = options
    this.createClient = options.createClient ?? createDefaultImapClient
  }

  /**
   * Polls a single IMAP connection, handling UIDVALIDITY resets safely by resetting lastUid to 0
   * and relying on email_thread_refs Message-ID deduplication.
   */
  async pollConnectionOnce(target: ImapConnectionTarget): Promise<{
    processedCount: number
    uidValidity: number
    lastUid: number
    uidValidityReset: boolean
  }> {
    const client = this.createClient(target.config)
    await client.connect()
    let processedCount = 0
    let uidValidity = target.state.uidValidity ?? 0
    let lastUid = target.state.lastUid ?? 0
    let uidValidityReset = false

    try {
      const lock = await client.getMailboxLock(target.config.imapMailbox || 'INBOX')
      try {
        const mailboxUidValidity = Number(client.mailbox ? (client.mailbox.uidValidity ?? 0) : 0)
        if (mailboxUidValidity > 0 && uidValidity > 0 && mailboxUidValidity !== uidValidity) {
          uidValidityReset = true
          lastUid = 0
          this.options.logger?.warn(
            {
              connectionId: target.connectionId,
              previousUidValidity: uidValidity,
              nextUidValidity: mailboxUidValidity
            },
            'IMAP UIDVALIDITY changed; resetting cursor to 0 with Message-ID deduplication'
          )
        }
        if (mailboxUidValidity > 0) {
          uidValidity = mailboxUidValidity
        }

        const fetchRange = `${lastUid + 1}:*`
        for await (const msg of client.fetch(
          fetchRange,
          { uid: true, source: true },
          { uid: true }
        )) {
          if (msg.uid <= lastUid) continue
          const normalized = await parseRawMimeMessage(msg.source)
          if (normalized) {
            await this.options.onEmail({
              workspaceId: target.workspaceId,
              email: normalized
            })
            processedCount += 1
          }
          if (msg.uid > lastUid) {
            lastUid = msg.uid
            await this.options.saveState({
              connectionId: target.connectionId,
              workspaceId: target.workspaceId,
              uidValidity,
              lastUid
            })
          }
        }

        if (processedCount === 0 || uidValidityReset) {
          await this.options.saveState({
            connectionId: target.connectionId,
            workspaceId: target.workspaceId,
            uidValidity,
            lastUid
          })
        }

        return { processedCount, uidValidity, lastUid, uidValidityReset }
      } finally {
        lock.release()
      }
    } finally {
      await client.logout().catch(() => undefined)
    }
  }

  async runCycle(): Promise<void> {
    if (this.isPolling) return
    this.isPolling = true
    try {
      const targets = await this.options.loadTargets()
      for (const target of targets) {
        try {
          await this.pollConnectionOnce(target)
        } catch (err) {
          this.options.logger?.error(
            {
              connectionId: target.connectionId,
              workspaceId: target.workspaceId,
              err: err instanceof Error ? err.message : String(err)
            },
            'IMAP poll cycle failed for connection'
          )
        }
      }
    } finally {
      this.isPolling = false
    }
  }

  start(): void {
    if (this.timer) return
    const intervalMs = this.options.intervalMs ?? 30_000
    this.timer = setInterval(() => {
      void this.runCycle()
    }, intervalMs)
    this.options.logger?.info({ intervalMs }, 'IMAP polling worker started')
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
      this.options.logger?.info({}, 'IMAP polling worker stopped')
    }
  }
}
