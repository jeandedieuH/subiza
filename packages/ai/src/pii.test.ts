import { describe, expect, test } from 'bun:test'
import { redactPii, restorePii } from './pii'

describe('PII redactor', () => {
  test('redacts and reversibly restores common PII', () => {
    const input = 'Email jane.doe@example.com or call +1 (415) 555-0132. Card 4242 4242 4242 4242.'
    const redacted = redactPii({ text: input })

    expect(redacted.text).not.toContain('jane.doe@example.com')
    expect(redacted.text).not.toContain('4242 4242 4242 4242')
    expect(redacted.text).toContain('[EMAIL_')
    expect(redacted.text).toContain('[CARD_')
    expect(restorePii({ text: redacted.text, placeholders: redacted.placeholders })).toBe(input)
  })

  test('does not treat an invalid card-like number as a card', () => {
    const redacted = redactPii({ text: 'Reference 4242 4242 4242 4241 remains visible' })
    expect(redacted.text).toContain('4242 4242 4242 4241')
  })
})
