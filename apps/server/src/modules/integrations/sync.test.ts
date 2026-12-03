import { describe, expect, test } from 'bun:test'
import { createHmac, generateKeyPairSync, sign } from 'node:crypto'
import { externalThreadKey, verifyDiscordSignature, verifySlackSignature } from './sync'

describe('integration webhook signatures', () => {
  test('accepts a valid Slack signature and rejects tampering', () => {
    const signingSecret = 'slack-test-secret'
    const timestamp = String(Math.floor(Date.now() / 1000))
    const body = JSON.stringify({ type: 'event_callback' })
    const signature = `v0=${createHmac('sha256', signingSecret).update(`v0:${timestamp}:${body}`).digest('hex')}`

    expect(verifySlackSignature({ signingSecret, timestamp, body, signature })).toBe(true)
    expect(verifySlackSignature({ signingSecret, timestamp, body: `${body} `, signature })).toBe(
      false
    )
  })

  test('rejects stale Slack timestamps', () => {
    const signingSecret = 'slack-test-secret'
    const timestamp = String(Math.floor(Date.now() / 1000) - 60 * 10)
    const body = '{}'
    const signature = `v0=${createHmac('sha256', signingSecret).update(`v0:${timestamp}:${body}`).digest('hex')}`
    expect(verifySlackSignature({ signingSecret, timestamp, body, signature })).toBe(false)
  })

  test('accepts a valid Discord Ed25519 interaction signature', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    // Discord publishes the raw 32-byte public key. SPKI's fixed DER prefix is 12 bytes,
    // so the final 32 bytes are the key representation Discord expects in app settings.
    const rawPublicKey = publicKey
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('hex')
    const timestamp = '1700000000'
    const body = JSON.stringify({ type: 1 })
    const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString('hex')

    expect(verifyDiscordSignature({ publicKey: rawPublicKey, timestamp, body, signature })).toBe(
      true
    )
    expect(
      verifyDiscordSignature({ publicKey: rawPublicKey, timestamp, body: '{}', signature })
    ).toBe(false)
  })

  test('builds stable external thread keys', () => {
    expect(externalThreadKey({ provider: 'slack', channelId: 'C123', threadId: '123.4' })).toBe(
      'slack:C123:123.4'
    )
    expect(externalThreadKey({ provider: 'discord', channelId: '999' })).toBe('discord:999:channel')
  })
})
