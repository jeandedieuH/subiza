import { describe, expect, test } from 'bun:test'
import type { SystemSmtpEmailInput } from '@subiza/channels'
import { parseEnv } from '@subiza/env/server'
import type { AppLogger } from '../libs/logger'
import { sendSystemEmail } from '../libs/system-email'

function createEnv(overrides: Record<string, string> = {}) {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://subiza_app:subiza_app_dev@localhost:5432/subiza',
    SUBIZA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-characters',
    LOG_LEVEL: 'silent',
    ...overrides
  })
}

function createFakeLogger() {
  const infoCalls: Array<{ obj: unknown; msg: string }> = []
  const warnCalls: Array<{ obj: unknown; msg: string }> = []
  const logger = {
    info(obj: unknown, msg: string) {
      infoCalls.push({ obj, msg })
    },
    warn(obj: unknown, msg: string) {
      warnCalls.push({ obj, msg })
    }
  } as unknown as AppLogger

  return { logger, infoCalls, warnCalls }
}

interface CapturedRequest {
  url: string
  method: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

function createMockFetch(status = 200, responseBody: unknown = { id: 'msg_123' }) {
  const requests: CapturedRequest[] = []
  const fetchImpl = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ) => {
    const rawHeaders = new Headers(init?.headers)
    const headers: Record<string, string> = {}
    rawHeaders.forEach((value, key) => {
      headers[key.toLowerCase()] = value
    })
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
    requests.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body
    })
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as unknown as typeof fetch

  return { fetchImpl, requests }
}

describe('sendSystemEmail', () => {
  test('cloud mode sends via Emailit even if self-hosted drivers are configured', async () => {
    const { logger } = createFakeLogger()
    const { fetchImpl, requests } = createMockFetch(201, { id: 'em_123', status: 'pending' })
    let smtpCalled = false

    await sendSystemEmail({
      env: createEnv({
        SUBIZA_DEPLOYMENT_MODE: 'cloud',
        EMAILIT_API_KEY: 'em_live_secret',
        MAIL_DRIVER: 'resend',
        RESEND_API_KEY: 're_ignored',
        SMTP_HOST: 'smtp.ignored.local',
        MAIL_FROM: 'noreply@subiza.xyz'
      }),
      logger,
      to: 'user@example.com',
      subject: 'Verify your Subiza email',
      html: '<p>Verify</p>',
      text: 'Verify',
      devLogContext: { email: 'user@example.com', url: 'https://app.subiza.xyz/verify' },
      fetchImpl,
      smtpSender: async () => {
        smtpCalled = true
      }
    })

    expect(smtpCalled).toBe(false)
    expect(requests).toHaveLength(1)
    const req = requests[0]
    expect(req?.url).toBe('https://api.emailit.com/v2/emails')
    expect(req?.method).toBe('POST')
    expect(req?.headers.authorization).toBe('Bearer em_live_secret')
    expect(req?.body).toEqual({
      from: 'noreply@subiza.xyz',
      to: ['user@example.com'],
      subject: 'Verify your Subiza email',
      html: '<p>Verify</p>',
      text: 'Verify'
    })
  })

  test('cloud mode skips and logs devLogContext in non-production when EMAILIT_API_KEY or MAIL_FROM is missing', async () => {
    const { logger, infoCalls, warnCalls } = createFakeLogger()
    const { fetchImpl, requests } = createMockFetch()
    const devLogContext = { email: 'user@example.com', url: 'https://app.subiza.xyz/magic' }

    await sendSystemEmail({
      env: createEnv({
        NODE_ENV: 'development',
        SUBIZA_DEPLOYMENT_MODE: 'cloud',
        MAIL_FROM: 'noreply@subiza.xyz'
      }),
      logger,
      to: 'user@example.com',
      subject: 'Sign in to Subiza',
      html: '<p>Sign in</p>',
      text: 'Sign in',
      devLogContext,
      fetchImpl
    })

    expect(requests).toHaveLength(0)
    expect(warnCalls).toHaveLength(0)
    expect(infoCalls).toHaveLength(1)
    expect(infoCalls[0]?.obj).toEqual(devLogContext)
    expect(infoCalls[0]?.msg).toContain('EMAILIT_API_KEY & MAIL_FROM')
  })

  test('logs warning without devLogContext in production when unconfigured', async () => {
    const { logger, infoCalls, warnCalls } = createFakeLogger()
    const { fetchImpl, requests } = createMockFetch()
    const secretUrl = 'https://app.subiza.xyz/magic?token=super-secret'

    await sendSystemEmail({
      env: createEnv({
        NODE_ENV: 'production',
        SUBIZA_DEPLOYMENT_MODE: 'cloud'
      }),
      logger,
      to: 'user@example.com',
      subject: 'Sign in to Subiza',
      html: '<p>Sign in</p>',
      text: 'Sign in',
      devLogContext: { email: 'user@example.com', url: secretUrl },
      fetchImpl
    })

    expect(requests).toHaveLength(0)
    expect(infoCalls).toHaveLength(0)
    expect(warnCalls).toHaveLength(1)
    expect(warnCalls[0]?.obj).toEqual({ requiredVars: 'EMAILIT_API_KEY & MAIL_FROM' })
    expect(JSON.stringify(warnCalls[0])).not.toContain(secretUrl)
    expect(JSON.stringify(warnCalls[0])).not.toContain('user@example.com')
  })

  test('self-hosted resend driver sends via Resend API', async () => {
    const { logger } = createFakeLogger()
    const { fetchImpl, requests } = createMockFetch(200, { id: 're_123' })

    await sendSystemEmail({
      env: createEnv({
        SUBIZA_DEPLOYMENT_MODE: 'self-hosted',
        MAIL_DRIVER: 'resend',
        RESEND_API_KEY: 're_live_secret',
        MAIL_FROM: 'support@acme.dev'
      }),
      logger,
      to: 'teammate@acme.dev',
      subject: "You're invited to Acme on Subiza",
      html: '<p>Invite</p>',
      text: 'Invite',
      devLogContext: { email: 'teammate@acme.dev' },
      fetchImpl
    })

    expect(requests).toHaveLength(1)
    const req = requests[0]
    expect(req?.url).toBe('https://api.resend.com/emails')
    expect(req?.method).toBe('POST')
    expect(req?.headers.authorization).toBe('Bearer re_live_secret')
    expect(req?.body).toEqual({
      from: 'support@acme.dev',
      to: ['teammate@acme.dev'],
      subject: "You're invited to Acme on Subiza",
      html: '<p>Invite</p>',
      text: 'Invite'
    })
  })

  test('self-hosted resend driver throws on non-2xx API response', async () => {
    const { logger } = createFakeLogger()
    const { fetchImpl } = createMockFetch(403, { message: 'Invalid API key' })

    await expect(
      sendSystemEmail({
        env: createEnv({
          SUBIZA_DEPLOYMENT_MODE: 'self-hosted',
          MAIL_DRIVER: 'resend',
          RESEND_API_KEY: 're_bad_key',
          MAIL_FROM: 'support@acme.dev'
        }),
        logger,
        to: 'teammate@acme.dev',
        subject: 'Sign in to Subiza',
        html: '<p>Sign in</p>',
        text: 'Sign in',
        devLogContext: { email: 'teammate@acme.dev' },
        fetchImpl
      })
    ).rejects.toThrow('Resend API error (403)')
  })

  test('self-hosted resend driver skips and logs in non-production when RESEND_API_KEY or MAIL_FROM is missing', async () => {
    const { logger, infoCalls, warnCalls } = createFakeLogger()
    const { fetchImpl, requests } = createMockFetch()
    const devLogContext = { email: 'teammate@acme.dev', inviteUrl: 'https://acme.dev/invite/abc' }

    await sendSystemEmail({
      env: createEnv({
        NODE_ENV: 'test',
        SUBIZA_DEPLOYMENT_MODE: 'self-hosted',
        MAIL_DRIVER: 'resend',
        MAIL_FROM: 'support@acme.dev'
      }),
      logger,
      to: 'teammate@acme.dev',
      subject: 'Invite',
      html: '<p>Invite</p>',
      text: 'Invite',
      devLogContext,
      fetchImpl
    })

    expect(requests).toHaveLength(0)
    expect(warnCalls).toHaveLength(0)
    expect(infoCalls).toHaveLength(1)
    expect(infoCalls[0]?.obj).toEqual(devLogContext)
    expect(infoCalls[0]?.msg).toContain('RESEND_API_KEY & MAIL_FROM')
  })

  test('self-hosted default smtp driver invokes SMTP sender with expected config', async () => {
    const { logger } = createFakeLogger()
    const smtpCalls: SystemSmtpEmailInput[] = []

    await sendSystemEmail({
      env: createEnv({
        SUBIZA_DEPLOYMENT_MODE: 'self-hosted',
        SMTP_HOST: 'smtp.acme.dev',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'mailer',
        SMTP_PASSWORD: 'secret-password',
        MAIL_FROM: 'support@acme.dev'
      }),
      logger,
      to: 'owner@acme.dev',
      subject: 'Sign in to Subiza',
      html: '<p>Magic link</p>',
      text: 'Magic link',
      devLogContext: { email: 'owner@acme.dev' },
      smtpSender: async (input) => {
        smtpCalls.push(input)
      }
    })

    expect(smtpCalls).toHaveLength(1)
    expect(smtpCalls[0]).toEqual({
      smtpHost: 'smtp.acme.dev',
      smtpPort: 465,
      smtpSecure: true,
      smtpUser: 'mailer',
      smtpPass: 'secret-password',
      from: 'support@acme.dev',
      to: 'owner@acme.dev',
      subject: 'Sign in to Subiza',
      html: '<p>Magic link</p>',
      text: 'Magic link'
    })
  })

  test('self-hosted smtp driver skips and logs in non-production when SMTP_HOST or MAIL_FROM is missing', async () => {
    const { logger, infoCalls, warnCalls } = createFakeLogger()
    let smtpCalled = false
    const devLogContext = { email: 'owner@acme.dev', url: 'https://acme.dev/magic' }

    await sendSystemEmail({
      env: createEnv({
        NODE_ENV: 'development',
        SUBIZA_DEPLOYMENT_MODE: 'self-hosted'
      }),
      logger,
      to: 'owner@acme.dev',
      subject: 'Sign in to Subiza',
      html: '<p>Magic link</p>',
      text: 'Magic link',
      devLogContext,
      smtpSender: async () => {
        smtpCalled = true
      }
    })

    expect(smtpCalled).toBe(false)
    expect(warnCalls).toHaveLength(0)
    expect(infoCalls).toHaveLength(1)
    expect(infoCalls[0]?.obj).toEqual(devLogContext)
    expect(infoCalls[0]?.msg).toContain('SMTP_HOST & MAIL_FROM')
  })
})
