import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { verifyAndParseInboundWebhook } from '../email/webhooks'

describe('@subiza/channels inbound webhook verification & parsing', () => {
  test('verifies and parses Resend Svix webhook', async () => {
    const rawSecret = 'super-secret-resend-key'
    const webhookSecret = `whsec_${Buffer.from(rawSecret, 'utf8').toString('base64')}`
    const payload = {
      type: 'email.received',
      data: {
        message_id: '<gmail-1@mail.gmail.com>',
        from: 'Alice <alice@acme.com>',
        to: ['support@inbound.subiza.xyz'],
        subject: 'Help with SSO',
        text: 'Hello support!',
        headers: {
          'In-Reply-To': '<prev@inbound.subiza.xyz>',
          References: '<root@acme.com> <prev@inbound.subiza.xyz>'
        }
      }
    }
    const rawBody = JSON.stringify(payload)
    const svixId = 'msg_123'
    const svixTimestamp = String(Math.floor(Date.now() / 1000))
    const sig = createHmac('sha256', Buffer.from(rawSecret, 'utf8'))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`)
      .digest('base64')

    const res = await verifyAndParseInboundWebhook({
      provider: 'resend',
      headers: {
        'svix-id': svixId,
        'svix-timestamp': svixTimestamp,
        'svix-signature': `v1,${sig}`
      },
      rawBody,
      parsedBody: payload,
      webhookSecret
    })

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.email.from.email).toBe('alice@acme.com')
      expect(res.email.from.name).toBe('Alice')
      expect(res.email.inReplyTo).toBe('<prev@inbound.subiza.xyz>')
      expect(res.email.references).toEqual(['<root@acme.com>', '<prev@inbound.subiza.xyz>'])
    }

    const staleSig = createHmac('sha256', Buffer.from(rawSecret, 'utf8'))
      .update(`${svixId}.1700000000.${rawBody}`)
      .digest('base64')
    const staleRes = await verifyAndParseInboundWebhook({
      provider: 'resend',
      headers: {
        'svix-id': svixId,
        'svix-timestamp': '1700000000',
        'svix-signature': `v1,${staleSig}`
      },
      rawBody,
      parsedBody: payload,
      webhookSecret
    })
    expect(staleRes.ok).toBe(false)
  })

  test('verifies Postmark, Mailgun, and Emailit webhooks and rejects tampered signatures', async () => {
    const postmarkBody = {
      FromFull: { Email: 'bob@outlook.com', Name: 'Bob' },
      ToFull: [{ Email: 'support@subiza.xyz' }],
      Subject: 'Outlook ticket',
      TextBody: 'Cannot login',
      MessageID: 'pm-123',
      Headers: [{ Name: 'Message-ID', Value: '<pm-123@outlook.com>' }]
    }
    const pmOk = await verifyAndParseInboundWebhook({
      provider: 'postmark',
      headers: { 'x-postmark-webhook-token': 'pm-secret' },
      rawBody: JSON.stringify(postmarkBody),
      parsedBody: postmarkBody,
      webhookSecret: 'pm-secret'
    })
    expect(pmOk.ok).toBe(true)

    const mgTimestamp = String(Math.floor(Date.now() / 1000))
    const mgToken = 'tok123'
    const mgSecret = 'mg-secret'
    const mgSig = createHmac('sha256', mgSecret).update(`${mgTimestamp}${mgToken}`).digest('hex')
    const mgBody = {
      timestamp: mgTimestamp,
      token: mgToken,
      signature: mgSig,
      sender: 'carol@icloud.com',
      recipient: 'support@subiza.xyz',
      subject: 'Apple Mail thread',
      'body-plain': 'Hi from iOS',
      'Message-Id': '<icloud-1@icloud.com>'
    }
    const mgOk = await verifyAndParseInboundWebhook({
      provider: 'mailgun',
      headers: {},
      rawBody: JSON.stringify(mgBody),
      parsedBody: mgBody,
      webhookSecret: mgSecret
    })
    expect(mgOk.ok).toBe(true)

    const emailitPayload = {
      from: 'dave@acme.com',
      to: ['support@subiza.xyz'],
      subject: 'Emailit test',
      text: 'Working great'
    }
    const emailitRaw = JSON.stringify(emailitPayload)
    const emailitSig = createHmac('sha256', 'em-secret').update(emailitRaw).digest('hex')
    const emailitOk = await verifyAndParseInboundWebhook({
      provider: 'emailit',
      headers: { 'x-emailit-signature': `sha256=${emailitSig}` },
      rawBody: emailitRaw,
      parsedBody: emailitPayload,
      webhookSecret: 'em-secret'
    })
    expect(emailitOk.ok).toBe(true)

    const badSig = await verifyAndParseInboundWebhook({
      provider: 'emailit',
      headers: { 'x-emailit-signature': 'sha256=deadbeef' },
      rawBody: emailitRaw,
      parsedBody: emailitPayload,
      webhookSecret: 'em-secret'
    })
    expect(badSig.ok).toBe(false)
  })
})
