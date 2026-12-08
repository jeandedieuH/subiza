import { afterEach, describe, expect, mock, test } from 'bun:test'
import {
  approveMcpTool,
  fetchInstanceInfo,
  signInWithEmail,
  verifyTwoFactorCode
} from '../lib/api-client'
import { useSessionStore } from '../stores/session-store'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('mobile api-client', () => {
  test('validates /api/v1/instance handshake on self-hosted URL', async () => {
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('https://support.acme.com/api/v1/instance')
      return new Response(
        JSON.stringify({
          mode: 'self-hosted',
          setupRequired: false,
          signupEnabled: true,
          emailVerificationRequired: false,
          socialProviders: ['google']
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }) as unknown as typeof fetch

    const res = await fetchInstanceInfo('support.acme.com/')
    expect(res.serverUrl).toBe('https://support.acme.com')
    expect(res.instance.mode).toBe('self-hosted')
  })

  test('captures Better Auth Bearer token from set-auth-token header and handles 2FA', async () => {
    globalThis.fetch = mock(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/auth/sign-in/email')) {
        return new Response(JSON.stringify({ twoFactorRedirect: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'set-cookie': 'better-auth.2fa=xyz' }
        })
      }
      return new Response(
        JSON.stringify({
          user: { id: 'usr_1', name: 'Amina', email: 'amina@acme.com' }
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'set-auth-token': 'bearer_tok_123'
          }
        }
      )
    }) as unknown as typeof fetch

    const step1 = await signInWithEmail('https://app.subiza.xyz', {
      email: 'amina@acme.com',
      password: 'password12345'
    })
    expect(step1.requiresTwoFactor).toBe(true)

    const step2 = await verifyTwoFactorCode('https://app.subiza.xyz', {
      code: '123456',
      mode: 'totp',
      pendingCookies: step1.pendingCookies
    })
    expect(step2.token).toBe('bearer_tok_123')
    expect(step2.user.email).toBe('amina@acme.com')
  })

  test('sends Authorization Bearer header when approving MCP tools', async () => {
    useSessionStore.setState({
      serverUrl: 'https://support.acme.com',
      authToken: 'tok_mobile_999'
    })

    globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(
        'https://support.acme.com/api/v1/workspaces/ws_1/mcp/approvals/apr_1/approve'
      )
      const headers = init?.headers as Record<string, string>
      expect(headers.Authorization).toBe('Bearer tok_mobile_999')
      return new Response(JSON.stringify({ approval: { id: 'apr_1', status: 'approved' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    }) as unknown as typeof fetch

    const res = await approveMcpTool('ws_1', 'apr_1')
    expect(res.approval.status).toBe('approved')
  })
})
