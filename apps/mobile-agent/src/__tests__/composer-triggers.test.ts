import { describe, expect, test } from 'bun:test'
import { detectComposerTrigger, replaceComposerTrigger } from '../lib/composer-triggers'

describe('detectComposerTrigger', () => {
  test('detects #macro trigger at start or after whitespace', () => {
    expect(detectComposerTrigger('#refund', 7)).toEqual({
      kind: 'macro',
      query: 'refund',
      startIndex: 0,
      endIndex: 7
    })
    expect(detectComposerTrigger('Hello #vip', 10)).toEqual({
      kind: 'macro',
      query: 'vip',
      startIndex: 6,
      endIndex: 10
    })
  })

  test('detects @mention trigger and ignores email addresses', () => {
    expect(detectComposerTrigger('Please check @ali', 17)).toEqual({
      kind: 'mention',
      query: 'ali',
      startIndex: 13,
      endIndex: 17
    })
    expect(detectComposerTrigger('user@example.com', 16)).toBeNull()
  })
})

describe('replaceComposerTrigger', () => {
  test('replaces trigger slice with mention token and trailing space', () => {
    const trigger = detectComposerTrigger('Hi @al', 6)
    expect(trigger).not.toBeNull()
    if (!trigger) return
    const next = replaceComposerTrigger('Hi @al', trigger, '@[usr_123]')
    expect(next).toEqual({
      text: 'Hi @[usr_123] ',
      cursorIndex: 14
    })
  })
})
