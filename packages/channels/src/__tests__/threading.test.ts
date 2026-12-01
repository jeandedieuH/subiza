import { describe, expect, test } from 'bun:test'
import {
  detectAutoReply,
  generateReplyToAddress,
  normalizeEmailSubject,
  normalizeMessageId,
  parseReferencesHeader,
  resolveThreadFromCandidates,
  verifyReplyToAddress
} from '../email/threading'

describe('@subiza/channels multi-heuristic threading & loop suppression', () => {
  const workspaceId = '01960000-0000-7000-8000-000000000010'
  const convId = '01960000-0000-7000-8000-000000000099'
  const secret = 'workspace-hmac-secret-test'

  test('normalizes Message-IDs, References, and Re:/Fwd: subjects', () => {
    expect(normalizeMessageId('  <ABC@Mail.Example.COM> ')).toBe('<abc@mail.example.com>')
    expect(parseReferencesHeader('<A@x.com> <B@x.com> <a@x.com>')).toEqual([
      '<a@x.com>',
      '<b@x.com>'
    ])
    expect(normalizeEmailSubject('Re: Fwd: [2] Re: Billing Failure')).toBe('Billing Failure')
  })

  test('generates and verifies signed reply+<token>@ addresses', () => {
    const addr = generateReplyToAddress({
      workspaceId,
      conversationId: convId,
      replyDomain: 'inbound.subiza.dev',
      secret
    })
    expect(addr).toMatch(/^reply\+[0-9a-f]{32}\.[0-9a-f]{16}@inbound\.subiza\.dev$/)

    const verified = verifyReplyToAddress({
      addresses: [addr],
      secret,
      workspaceId
    })
    expect(verified).toEqual({ conversationId: convId })

    // Tampered token fails verification
    const tampered = addr.replace('reply+0', 'reply+1')
    expect(
      verifyReplyToAddress({
        addresses: [tampered],
        secret,
        workspaceId
      })
    ).toBeNull()
  })

  test('resolves Gmail/Outlook/Apple Mail replies via In-Reply-To -> References -> reply+<token>@', async () => {
    const knownRefs = new Map<string, string>([
      ['<root@acme.com>', convId],
      ['<agent-reply@inbound.subiza.dev>', convId]
    ])

    // 1. Gmail In-Reply-To match
    const byInReplyTo = await resolveThreadFromCandidates({
      inReplyTo: '<Agent-Reply@inbound.subiza.dev>',
      references: ['<root@acme.com>'],
      toAddresses: ['support@inbound.subiza.dev'],
      workspaceId,
      hmacSecret: secret,
      lookupByMessageId: async (id) => knownRefs.get(id) ?? null,
      verifyConversationExists: async (id) => id === convId
    })
    expect(byInReplyTo).toEqual({ conversationId: convId, matchedBy: 'in_reply_to' })

    // 2. Apple Mail / broken client missing In-Reply-To, falls back to References (newest first)
    const byReferences = await resolveThreadFromCandidates({
      references: ['<unknown@other.com>', '<root@acme.com>'],
      toAddresses: ['support@inbound.subiza.dev'],
      workspaceId,
      hmacSecret: secret,
      lookupByMessageId: async (id) => knownRefs.get(id) ?? null,
      verifyConversationExists: async (id) => id === convId
    })
    expect(byReferences).toEqual({ conversationId: convId, matchedBy: 'references' })

    // 3. Outlook stripping all headers, falls back to signed reply+<token>@
    const signedAddr = generateReplyToAddress({
      workspaceId,
      conversationId: convId,
      replyDomain: 'inbound.subiza.dev',
      secret
    })
    const byToken = await resolveThreadFromCandidates({
      references: [],
      toAddresses: [{ email: signedAddr }],
      workspaceId,
      hmacSecret: secret,
      lookupByMessageId: async () => null,
      verifyConversationExists: async (id) => id === convId
    })
    expect(byToken).toEqual({ conversationId: convId, matchedBy: 'reply_to_token' })
  })

  test('suppresses Auto-Submitted, Precedence: bulk, OOF, and MAILER-DAEMON auto-replies', () => {
    expect(
      detectAutoReply({ 'Auto-Submitted': 'auto-replied' }, 'alice@acme.com').isAutoReply
    ).toBe(true)
    expect(detectAutoReply({ Precedence: 'bulk' }, 'alice@acme.com').isAutoReply).toBe(true)
    expect(
      detectAutoReply({ 'X-Auto-Response-Suppress': 'OOF, All' }, 'alice@acme.com').isAutoReply
    ).toBe(true)
    expect(detectAutoReply({}, 'MAILER-DAEMON@mx.acme.com').isAutoReply).toBe(true)
    expect(detectAutoReply({ 'Auto-Submitted': 'no' }, 'alice@acme.com').isAutoReply).toBe(false)
  })
})
