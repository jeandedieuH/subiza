import { describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SubizaMessage } from '../client-types'

/**
 * Guards the shared wire fixtures in `contract/fixtures/` — every SDK test
 * suite (TS, Dart, Kotlin, Swift) consumes these files, so a malformed fixture
 * would poison four implementations at once. Structural invariants only; the
 * authoritative shape check against the live server belongs to the contract
 * integration test in `apps/server`.
 */

const FIXTURES_DIR = join(import.meta.dir, '..', '..', 'contract', 'fixtures')

function loadFixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, name), 'utf8')) as Record<string, unknown>
}

function expectMessageShape(message: unknown, context: string): void {
  const m = message as SubizaMessage & Record<string, unknown>
  expect(typeof m.id, `${context}.id`).toBe('string')
  expect(typeof m.conversationId, `${context}.conversationId`).toBe('string')
  expect(typeof m.seqNum, `${context}.seqNum`).toBe('number')
  expect(['contact', 'agent', 'ai_agent', 'system'], `${context}.actorType`).toContain(m.actorType)
  expect(typeof m.eventType, `${context}.eventType`).toBe('string')
  expect(typeof m.bodyMarkdown, `${context}.bodyMarkdown`).toBe('string')
  expect(Array.isArray(m.attachments), `${context}.attachments`).toBe(true)
  expect(typeof m.createdAt, `${context}.createdAt`).toBe('string')
  for (const attachment of m.attachments) {
    expect(typeof attachment.id, `${context}.attachment.id`).toBe('string')
    expect(typeof attachment.filename, `${context}.attachment.filename`).toBe('string')
    expect(typeof attachment.mimeType, `${context}.attachment.mimeType`).toBe('string')
    expect(typeof attachment.sizeBytes, `${context}.attachment.sizeBytes`).toBe('number')
    expect(typeof attachment.url, `${context}.attachment.url`).toBe('string')
  }
}

describe('contract fixtures', () => {
  it('contains exactly the documented fixture set', () => {
    const files = readdirSync(FIXTURES_DIR).sort()
    expect(files).toEqual([
      'attachment-upload-response.json',
      'conversations-list.json',
      'csat-response.json',
      'error-401.json',
      'init-response-new-visitor.json',
      'init-response-returning.json',
      'messages-list.json',
      'proactive-null.json',
      'proactive-trigger.json',
      'realtime-frames.json',
      'register-push-response.json',
      'send-message-response.json'
    ])
  })

  it('init responses satisfy the session-init shape', () => {
    for (const name of ['init-response-new-visitor.json', 'init-response-returning.json']) {
      const fixture = loadFixture(name)
      expect(typeof fixture.sessionToken, name).toBe('string')
      expect((fixture.sessionToken as string).startsWith('sw1.'), name).toBe(true)
      expect(typeof fixture.anonymousToken, name).toBe('string')
      expect(typeof fixture.contactId, name).toBe('string')
      expect(typeof fixture.merged, name).toBe('boolean')
      expect(typeof fixture.lastSeq, name).toBe('number')
      const branding = fixture.branding as Record<string, unknown>
      expect(typeof branding.workspaceName, name).toBe('string')
      expect(typeof branding.brandColor, name).toBe('string')
      expect(typeof branding.defaultLocale, name).toBe('string')
      expect(Array.isArray(fixture.messages), name).toBe(true)
      for (const [index, message] of (fixture.messages as unknown[]).entries()) {
        expectMessageShape(message, `${name}.messages[${index}]`)
      }
    }
    // The two fixtures must differ in the one dimension that defines them.
    expect(loadFixture('init-response-new-visitor.json').conversationId).toBeNull()
    expect(typeof loadFixture('init-response-returning.json').conversationId).toBe('string')
  })

  it('message-carrying fixtures carry well-shaped messages', () => {
    const send = loadFixture('send-message-response.json')
    expect(typeof send.conversationId).toBe('string')
    expectMessageShape(send.message, 'send-message-response.message')

    const list = loadFixture('messages-list.json')
    expect(Array.isArray(list.messages)).toBe(true)
    expect((list.messages as unknown[]).length).toBeGreaterThan(0)
    for (const [index, message] of (list.messages as unknown[]).entries()) {
      expectMessageShape(message, `messages-list[${index}]`)
    }
    // At least one fixture message exercises the attachment shape.
    expect((list.messages as SubizaMessage[]).some((m) => m.attachments.length > 0)).toBe(true)
  })

  it('realtime frames cover every documented frame type with correct wire types', () => {
    const fixture = loadFixture('realtime-frames.json')
    const frames = fixture.frames as Record<string, Record<string, unknown>>
    const expectedTypes = [
      'timeline.event.created',
      'sync.batch',
      'sync.required',
      'presence.typing',
      'message.read',
      'presence.support',
      'error'
    ]
    for (const type of expectedTypes) {
      expect(frames[type], type).toBeDefined()
      expect(frames[type]?.type, type).toBe(type)
    }
    expectMessageShape(
      (frames['timeline.event.created'] as { message: unknown }).message,
      'timeline.event.created.message'
    )
    const syncBatch = frames['sync.batch'] as { events: unknown[]; lastSeq: unknown }
    expect(Array.isArray(syncBatch.events)).toBe(true)
    expect(typeof syncBatch.lastSeq).toBe('number')
    for (const [index, event] of syncBatch.events.entries()) {
      expectMessageShape(event, `sync.batch.events[${index}]`)
    }
    const typing = frames['presence.typing'] as { typers: unknown[] }
    expect(Array.isArray(typing.typers)).toBe(true)

    const clientFrames = fixture.clientFrames as Record<string, Record<string, unknown>>
    for (const type of ['sync', 'ping', 'presence.typing', 'message.read']) {
      expect(clientFrames[type]?.type, `client ${type}`).toBe(type)
    }
  })

  it('small-response fixtures carry their documented shapes', () => {
    const attachment = loadFixture('attachment-upload-response.json')
    expect(typeof (attachment.attachment as Record<string, unknown>).id).toBe('string')

    expect(loadFixture('register-push-response.json').registered).toBe(true)

    const trigger = loadFixture('proactive-trigger.json')
    const triggerBody = trigger.trigger as Record<string, unknown>
    expect(typeof triggerBody.id).toBe('string')
    expect(typeof triggerBody.messageMarkdown).toBe('string')
    expect(typeof triggerBody.delaySeconds).toBe('number')
    expect(loadFixture('proactive-null.json').trigger).toBeNull()

    const csat = loadFixture('csat-response.json')
    expect(typeof (csat.rating as Record<string, unknown>).score).toBe('number')

    expect(typeof loadFixture('error-401.json').error).toBe('string')

    const conversations = loadFixture('conversations-list.json')
    const first = (conversations.conversations as Record<string, unknown>[])[0]
    expect(typeof first?.id).toBe('string')
    expect(typeof first?.channel).toBe('string')
    expect(typeof first?.status).toBe('string')
  })
})
