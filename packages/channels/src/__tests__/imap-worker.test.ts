import { describe, expect, test } from 'bun:test'
import {
  type ImapClientLike,
  type ImapConnectionTarget,
  ImapPollingWorker
} from '../email/imap-worker'
import type { NormalizedInboundEmail } from '../email/types'

function buildSampleMime(messageId: string, bodyText: string): Buffer {
  return Buffer.from(
    [
      'From: Alice <alice@acme.com>',
      'To: Support <support@subiza.xyz>',
      `Message-ID: ${messageId}`,
      'Subject: IMAP Poll Test',
      'Content-Type: text/plain; charset=utf-8',
      '',
      bodyText
    ].join('\r\n'),
    'utf8'
  )
}

describe('@subiza/channels ImapPollingWorker', () => {
  test('polls new messages and resets lastUid when UIDVALIDITY changes', async () => {
    const received: NormalizedInboundEmail[] = []
    let savedState = { uidValidity: 100, lastUid: 42 }

    const target: ImapConnectionTarget = {
      connectionId: 'conn-1',
      workspaceId: 'ws-1',
      config: {
        provider: 'email_imap_smtp',
        fromEmail: 'support@subiza.xyz',
        fromName: 'Subiza',
        replyDomain: 'subiza.xyz',
        smtpHost: 'smtp.subiza.xyz',
        smtpPort: 587,
        smtpSecure: false,
        smtpUser: 'u',
        smtpPass: 'p',
        imapHost: 'imap.subiza.xyz',
        imapPort: 993,
        imapSecure: true,
        imapUser: 'u',
        imapPass: 'p',
        imapMailbox: 'INBOX',
        pollIntervalSeconds: 30
      },
      state: { uidValidity: 100, lastUid: 42 }
    }

    const fakeClient: ImapClientLike = {
      // Simulated UIDVALIDITY reset from 100 -> 200
      mailbox: { uidValidity: 200 },
      async connect() {},
      async logout() {},
      async getMailboxLock() {
        return { release() {} }
      },
      async *fetch(range) {
        expect(range).toBe('1:*')
        yield {
          uid: 1,
          source: buildSampleMime('<imap-msg-1@acme.com>', 'Hello via IMAP!')
        }
        yield {
          uid: 2,
          source: buildSampleMime('<imap-msg-2@acme.com>', 'Second message via IMAP!')
        }
      }
    }

    const worker = new ImapPollingWorker({
      loadTargets: async () => [target],
      saveState: async ({ uidValidity, lastUid }) => {
        savedState = { uidValidity, lastUid }
      },
      onEmail: async ({ email }) => {
        received.push(email)
      },
      createClient: () => fakeClient
    })

    const summary = await worker.pollConnectionOnce(target)
    expect(summary.uidValidityReset).toBe(true)
    expect(summary.uidValidity).toBe(200)
    expect(summary.lastUid).toBe(2)
    expect(summary.processedCount).toBe(2)
    expect(savedState).toEqual({ uidValidity: 200, lastUid: 2 })
    expect(received.map((e) => e.messageId)).toEqual([
      '<imap-msg-1@acme.com>',
      '<imap-msg-2@acme.com>'
    ])
  })
})
