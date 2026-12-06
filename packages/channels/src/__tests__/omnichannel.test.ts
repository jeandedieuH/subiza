import { describe, expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import {
  buildWidgetContinuityEmail,
  normalizeApiChannelInboundMessage,
  parseFormEncodedBody,
  parseMetaWebhookPayload,
  parseTelegramWebhookPayload,
  parseTwilioInboundSms,
  parseTwilioStatusCallback,
  refreshEmailOAuthAccessToken,
  shouldRefreshOAuthToken,
  shouldSendWidgetEmailContinuity,
  signApiChannelPayload,
  verifyApiChannelSignature,
  verifyMetaSignature,
  verifyTelegramSecretToken,
  verifyTwilioSignature
} from '../index'

function metaSignature(secret: string, body: string) {
  return `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`
}

describe('Meta channel webhook security and normalization', () => {
  test('verifies X-Hub-Signature-256 using the exact raw body', () => {
    const body = JSON.stringify({ object: 'instagram', entry: [] })
    expect(
      verifyMetaSignature({
        appSecret: 'secret',
        rawBody: body,
        signatureHeader: metaSignature('secret', body)
      })
    ).toBe(true)
    expect(
      verifyMetaSignature({
        appSecret: 'secret',
        rawBody: `${body} `,
        signatureHeader: metaSignature('secret', body)
      })
    ).toBe(false)
  })

  test('normalizes Instagram story replies, quoted replies, media and read receipts', () => {
    const parsed = parseMetaWebhookPayload({
      provider: 'instagram',
      payload: {
        object: 'instagram',
        entry: [
          {
            messaging: [
              {
                sender: { id: 'user-1' },
                recipient: { id: 'page-1' },
                timestamp: 1_700_000_000_000,
                message: {
                  mid: 'mid-1',
                  text: 'reply text',
                  reply_to: { mid: 'mid-0' },
                  story_id: 'story-1',
                  attachments: [{ type: 'image', payload: { url: 'https://cdn.example/img.jpg' } }]
                }
              },
              {
                sender: { id: 'page-1' },
                recipient: { id: 'user-1' },
                timestamp: 1_700_000_001_000,
                read: { mid: 'outbound-1' }
              }
            ]
          }
        ]
      }
    })

    expect(parsed.messages).toHaveLength(1)
    expect(parsed.messages[0]).toMatchObject({
      externalMessageId: 'mid-1',
      senderId: 'user-1',
      replyToExternalMessageId: 'mid-0',
      storyId: 'story-1'
    })
    expect(parsed.messages[0]?.attachments[0]?.url).toBe('https://cdn.example/img.jpg')
    expect(parsed.statuses).toEqual([
      expect.objectContaining({ externalMessageId: 'outbound-1', status: 'read' })
    ])
  })
})

describe('Telegram webhook security and quoted reply mapping', () => {
  test('verifies the pre-shared secret token and parses reply_to_message_id', () => {
    expect(verifyTelegramSecretToken({ expectedSecret: 'abc', headerValue: 'abc' })).toBe(true)
    expect(verifyTelegramSecretToken({ expectedSecret: 'abc', headerValue: 'abd' })).toBe(false)

    const parsed = parseTelegramWebhookPayload({
      message: {
        message_id: 42,
        date: 1_700_000_000,
        chat: { id: 900 },
        from: { id: 123, first_name: 'Ada', username: 'ada' },
        text: 'quoted reply',
        reply_to_message: { message_id: 41 }
      }
    })
    expect(parsed[0]).toMatchObject({
      externalMessageId: '42',
      chatId: '900',
      senderId: '123',
      senderName: 'Ada',
      username: 'ada',
      replyToExternalMessageId: '41'
    })
  })
})

describe('Twilio SMS signatures, inbound media and delivery callbacks', () => {
  test('verifies signed form callbacks and parses inbound media', () => {
    const url = 'https://example.com/api/v1/webhooks/channels/twilio/conn_1'
    const params = {
      MessageSid: 'SM123',
      From: '+15550001',
      To: '+15550002',
      Body: 'hello',
      NumMedia: '1',
      MediaUrl0: 'https://api.twilio.com/media/1',
      MediaContentType0: 'image/jpeg'
    }
    let data = url
    for (const key of Object.keys(params).sort()) data += key + params[key as keyof typeof params]
    const signature = createHmac('sha1', 'auth').update(data, 'utf8').digest('base64')

    expect(
      verifyTwilioSignature({ authToken: 'auth', url, params, signatureHeader: signature })
    ).toBe(true)
    expect(verifyTwilioSignature({ authToken: 'auth', url, params, signatureHeader: 'bad' })).toBe(
      false
    )

    const inbound = parseTwilioInboundSms(params)
    expect(inbound).toMatchObject({ externalMessageId: 'SM123', from: '+15550001', text: 'hello' })
    expect(inbound?.media[0]?.contentType).toBe('image/jpeg')
  })

  test('parses terminal delivery statuses', () => {
    expect(
      parseTwilioStatusCallback({ MessageSid: 'SM1', MessageStatus: 'delivered' })
    ).toMatchObject({
      externalMessageId: 'SM1',
      status: 'delivered'
    })
    expect(
      parseTwilioStatusCallback({
        MessageSid: 'SM1',
        MessageStatus: 'undelivered',
        ErrorCode: '30008'
      })
    ).toMatchObject({
      status: 'undelivered',
      errorCode: '30008'
    })
    expect(
      parseTwilioStatusCallback(parseFormEncodedBody('MessageSid=SM1&MessageStatus=unknown'))
    ).toBeNull()
  })
})

describe('API channel signatures and inbound normalization', () => {
  test('signs and verifies callbacks inside the replay window', () => {
    const body = JSON.stringify({ type: 'message.created' })
    const timestamp = 1_700_000_000_000
    const signature = signApiChannelPayload({ secret: 'secret', timestamp, rawBody: body })
    expect(
      verifyApiChannelSignature({
        secret: 'secret',
        timestamp,
        signature,
        rawBody: body,
        now: timestamp + 1000
      })
    ).toBe(true)
    expect(
      verifyApiChannelSignature({
        secret: 'secret',
        timestamp,
        signature,
        rawBody: body,
        now: timestamp + 400_000
      })
    ).toBe(false)
  })

  test('normalizes quoted API-channel inbound messages', () => {
    const message = normalizeApiChannelInboundMessage({
      externalMessageId: 'm-1',
      externalContactId: 'customer-1',
      conversationExternalId: 'thread-1',
      contactName: 'Customer',
      text: 'hello',
      replyToExternalMessageId: 'm-0',
      timestamp: '2024-01-01T00:00:00.000Z'
    })
    expect(message).toMatchObject({
      externalMessageId: 'm-1',
      externalContactId: 'customer-1',
      conversationExternalId: 'thread-1',
      replyToExternalMessageId: 'm-0'
    })
  })
})

describe('Email OAuth and widget continuity policy', () => {
  test('refresh responses are normalized and expiry uses a clock-skew window', async () => {
    const fetcher = (async () =>
      new Response(
        JSON.stringify({
          access_token: 'next-access',
          refresh_token: 'next-refresh',
          expires_in: 3600
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as unknown as typeof fetch
    const token = await refreshEmailOAuthAccessToken({
      provider: 'email_oauth_gmail',
      clientId: 'client',
      clientSecret: 'secret',
      refreshToken: 'old-refresh',
      fetcher
    })
    expect(token.accessToken).toBe('next-access')
    expect(token.refreshToken).toBe('next-refresh')

    expect(shouldRefreshOAuthToken({ expiresAt: new Date(Date.now() + 30_000) })).toBe(true)
    expect(shouldRefreshOAuthToken({ expiresAt: new Date(Date.now() + 120_000) })).toBe(false)
  })

  test('only disconnected email-bearing widget contacts continue over email', () => {
    const oldDisconnected = new Date(Date.now() - 5 * 60_000)
    expect(
      shouldSendWidgetEmailContinuity({
        channel: 'widget',
        contactEmail: 'customer@example.com',
        widgetConnected: false,
        disconnectedSince: oldDisconnected
      })
    ).toBe(true)
    expect(
      shouldSendWidgetEmailContinuity({
        channel: 'widget',
        contactEmail: 'customer@example.com',
        widgetConnected: true,
        disconnectedSince: oldDisconnected
      })
    ).toBe(false)
    expect(
      shouldSendWidgetEmailContinuity({
        channel: 'instagram',
        contactEmail: 'customer@example.com',
        widgetConnected: false,
        disconnectedSince: oldDisconnected
      })
    ).toBe(false)

    const content = buildWidgetContinuityEmail({
      workspaceName: 'Acme',
      conversationSubject: 'Billing question',
      actorName: 'Sam',
      bodyMarkdown: 'Here is the answer.'
    })
    expect(content.subject).toBe('Re: Billing question')
    expect(content.text).toContain('Reply to this email')
  })
})
