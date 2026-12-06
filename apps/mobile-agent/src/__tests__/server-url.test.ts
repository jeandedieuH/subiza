import { describe, expect, test } from 'bun:test'
import { buildAgentWsUrl, DEFAULT_CLOUD_URL, normalizeServerUrl } from '../lib/server-url'

describe('normalizeServerUrl', () => {
  test('defaults empty input to Subiza Cloud URL', () => {
    expect(normalizeServerUrl('')).toBe(DEFAULT_CLOUD_URL)
    expect(normalizeServerUrl('   ')).toBe(DEFAULT_CLOUD_URL)
  })

  test('prepends https:// when scheme is omitted and strips path/trailing slash', () => {
    expect(normalizeServerUrl('support.acme.com/')).toBe('https://support.acme.com')
    expect(normalizeServerUrl('https://support.acme.com:8443/inbox')).toBe(
      'https://support.acme.com:8443'
    )
  })

  test('allows http:// for localhost, emulator, and LAN development hosts', () => {
    expect(normalizeServerUrl('http://localhost:3001')).toBe('http://localhost:3001')
    expect(normalizeServerUrl('http://127.0.0.1:3001')).toBe('http://127.0.0.1:3001')
    expect(normalizeServerUrl('http://10.0.2.2:3001')).toBe('http://10.0.2.2:3001')
    expect(normalizeServerUrl('http://192.168.1.42:3001')).toBe('http://192.168.1.42:3001')
  })

  test('rejects insecure http:// on public hosts', () => {
    expect(() => normalizeServerUrl('http://support.acme.com')).toThrow('HTTPS')
  })
})

describe('buildAgentWsUrl', () => {
  test('converts https to wss and attaches workspaceId and token query params', () => {
    const url = buildAgentWsUrl('https://support.acme.com', 'ws_123', 'tok_abc')
    expect(url).toBe('wss://support.acme.com/ws/agent?workspaceId=ws_123&token=tok_abc')
  })

  test('converts local http to ws', () => {
    const url = buildAgentWsUrl('http://localhost:3001', 'ws_123')
    expect(url).toBe('ws://localhost:3001/ws/agent?workspaceId=ws_123')
  })
})
