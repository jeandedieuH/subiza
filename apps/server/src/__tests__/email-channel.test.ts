import { describe, expect, test } from 'bun:test'
import { createAuth } from '@subiza/auth'
import { markdownToSafeHtml } from '@subiza/channels'
import type { DbClients } from '@subiza/db'
import { parseEnv } from '@subiza/env/server'
import { createApp } from '../app'
import {
  renderMagicLinkEmail,
  renderResetPasswordEmail,
  renderSupportReplyEmail
} from '../emails/render'
import { createLogger } from '../libs/logger'

function createTestEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent'
  })
}

describe('@subiza/server React Email & M2 channels routes', () => {
  test('renders SupportReplyEmail and MagicLinkEmail via React Email', async () => {
    const bodyHtml = markdownToSafeHtml('Hi **Alice**,\n\nWe fixed `webhook-v2`.')
    const reply = await renderSupportReplyEmail({
      workspaceName: 'Acme Support',
      agentName: 'Aline',
      subject: 'Re: Webhook issue',
      bodyHtml,
      conversationId: 'conv_01960000-0000-7000-8000-000000000001'
    })

    expect(reply.html).toContain('Acme Support')
    expect(reply.html).toContain('<strong>Alice</strong>')
    expect(reply.html).toContain('Aline')
    expect(reply.html).toContain('#926E1C')
    expect(reply.html).toContain('max-width:576px')
    expect(reply.html).not.toMatch(/[\d.]rem/)
    expect(reply.html).not.toContain('indigo')
    expect(reply.text).toContain('Acme Support')
    expect(reply.text).toContain('Alice')

    const magic = await renderMagicLinkEmail({
      url: 'https://app.subiza.xyz/api/auth/magic-link/verify?token=abc',
      recipientEmail: 'alice@acme.com'
    })
    expect(magic.html).toContain('Sign in to Subiza')
    expect(magic.html).toContain('alice@acme.com')
    expect(magic.html).toContain('https://app.subiza.xyz/api/auth/magic-link/verify?token=abc')
    expect(magic.html).toContain('#D6A829')
    expect(magic.html).toContain('#181207')
    expect(magic.html).toContain('max-width:448px')
    expect(magic.html).toContain('font-size:14px')
    expect(magic.html).not.toMatch(/[\d.]rem/)
    expect(magic.html).not.toContain('indigo')
    expect(magic.text).toContain('alice@acme.com')

    const reset = await renderResetPasswordEmail({
      url: 'https://app.subiza.xyz/reset-password?token=reset-123',
      recipientName: 'Alice',
      recipientEmail: 'alice@acme.com'
    })
    expect(reset.html).toContain('Reset your password')
    expect(reset.html).toContain('alice@acme.com')
    expect(reset.html).toContain('https://app.subiza.xyz/reset-password?token=reset-123')
    expect(reset.html).not.toMatch(/[\d.]rem/)
    expect(reset.text).toContain('alice@acme.com')
    expect(reset.text).toContain('https://app.subiza.xyz/reset-password?token=reset-123')
  })

  test('protects workspace email channel endpoints and validates webhook params', async () => {
    const env = createTestEnv()
    const fakeDb = {} as DbClients['appDb']
    const fakeClients = {
      appDb: fakeDb,
      adminDb: fakeDb
    } as DbClients

    const auth = createAuth({
      db: fakeDb,
      env,
      signupPolicy: () => ({ allowed: true })
    })
    const app = await createApp({
      env,
      dbClients: fakeClients,
      auth,
      logger: createLogger('silent')
    })

    const wsId = '01960000-0000-7000-8000-000000000001'

    const unauthList = await app.handle(
      new Request(`http://localhost/api/v1/workspaces/${wsId}/channels/email`)
    )
    expect(unauthList.status).toBe(401)

    const unauthPreview = await app.handle(
      new Request(`http://localhost/api/v1/workspaces/${wsId}/channels/email/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: 'Hi', bodyMarkdown: 'Hello' })
      })
    )
    expect(unauthPreview.status).toBe(401)

    const badProviderWebhook = await app.handle(
      new Request(`http://localhost/api/v1/webhooks/email/unknown_provider/${wsId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      })
    )
    expect(badProviderWebhook.status).toBe(422)

    await app.stop()
  })
})
