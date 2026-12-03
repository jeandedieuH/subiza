import { describe, expect, it } from 'bun:test'
import { createHmac } from 'node:crypto'
import {
  createWhatsAppCloudClient,
  getCustomerServiceWindowState,
  parseWhatsAppWebhookPayload,
  resolveWhatsappSendMode,
  verifyWhatsAppSignature,
  type WhatsAppCloudConfig
} from '../whatsapp'

const config: WhatsAppCloudConfig = {
  accessToken: 'token',
  appSecret: 'secret',
  phoneNumberId: 'phone',
  businessAccountId: 'business',
  webhookVerifyToken: 'verify',
  apiVersion: 'v22.0',
  apiBaseUrl: 'https://graph.example',
  defaultTemplateLanguage: 'en_US'
}

describe('WhatsApp webhook verification and normalization', () => {
  it('verifies Meta sha256 signatures using raw bytes', () => {
    const body = JSON.stringify({ object: 'whatsapp_business_account' })
    const digest = createHmac('sha256', config.appSecret).update(body).digest('hex')
    expect(
      verifyWhatsAppSignature({
        appSecret: config.appSecret,
        rawBody: body,
        signatureHeader: `sha256=${digest}`
      })
    ).toBe(true)
    expect(
      verifyWhatsAppSignature({
        appSecret: config.appSecret,
        rawBody: `${body} `,
        signatureHeader: `sha256=${digest}`
      })
    ).toBe(false)
  })

  it('normalizes text, media, replies and delivery statuses', () => {
    const parsed = parseWhatsAppWebhookPayload({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.1',
                    from: '+15551234567',
                    timestamp: '1730000000',
                    type: 'image',
                    image: { id: 'media1', mime_type: 'image/jpeg', caption: 'hi' },
                    context: { id: 'wamid.parent' }
                  }
                ],
                statuses: [{ id: 'wamid.out', status: 'delivered', timestamp: '1730000001' }]
              }
            }
          ]
        }
      ]
    })
    expect(parsed.messages[0]).toMatchObject({
      waMessageId: 'wamid.1',
      type: 'image',
      replyToMessageId: 'wamid.parent'
    })
    expect(parsed.messages[0]?.media?.id).toBe('media1')
    expect(parsed.statuses[0]?.status).toBe('delivered')
  })
})

describe('24-hour customer service window', () => {
  it('opens for exactly 24 hours and then requires a template', () => {
    const inbound = new Date('2025-01-01T12:00:00Z')
    expect(
      resolveWhatsappSendMode({ lastInboundAt: inbound, now: new Date('2025-01-02T11:59:59Z') })
    ).toBe('freeform')
    expect(
      resolveWhatsappSendMode({ lastInboundAt: inbound, now: new Date('2025-01-02T12:00:01Z') })
    ).toBe('template_required')
    expect(getCustomerServiceWindowState({ lastInboundAt: null }).open).toBe(false)
  })
})

describe('WhatsApp Cloud client', () => {
  it('sends freeform text and approved template payloads', async () => {
    const calls: Array<{ url: string; body: unknown }> = []
    const client = createWhatsAppCloudClient({
      config,
      fetcher: (async (url: string | URL, init?: RequestInit) => {
        calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null })
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.out' }] }), { status: 200 })
      }) as typeof fetch
    })
    const textResult = await client.sendTextMessage({ to: '+1', text: 'hello' })
    expect(textResult.waMessageId).toBe('wamid.out')
    expect(calls[0]?.url).toBe('https://graph.example/v22.0/phone/messages')
    expect(((calls[0]?.body ?? {}) as { type: string }).type).toBe('text')
    await client.sendTemplateMessage({
      to: '+1',
      templateName: 'support_followup',
      bodyVariables: ['hello']
    })
    expect(((calls[1]?.body ?? {}) as { type: string }).type).toBe('template')
  })

  it('extracts approved template metadata and variables', async () => {
    const client = createWhatsAppCloudClient({
      config,
      fetcher: (async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                name: 'support_followup',
                language: 'en_US',
                category: 'UTILITY',
                status: 'APPROVED',
                components: [{ type: 'BODY', text: 'Hi {{1}}, {{2}}' }]
              }
            ]
          }),
          { status: 200 }
        )) as unknown as typeof fetch
    })
    const templates = await client.listTemplates()
    expect(templates[0]).toMatchObject({
      name: 'support_followup',
      status: 'approved',
      variables: ['1', '2']
    })
  })
})
