import { describe, expect, test } from 'bun:test'
import { validateMcpToolArguments } from './guardrails'

const guardrails = {
  refund_customer: {
    amount: { type: 'number' as const, required: true, min: 0.01, max: 100 },
    currency: { type: 'string' as const, required: true, enum: ['USD', 'EUR'] },
    reason: { type: 'string' as const, required: false, max: 80 }
  }
}

describe('MCP guardrails', () => {
  test('accepts bounded valid arguments and rejects undeclared keys', () => {
    const result = validateMcpToolArguments({
      toolName: 'refund_customer',
      args: { amount: 12.5, currency: 'USD', reason: 'Duplicate charge' },
      guardrails
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.arguments.reason).toBe('Duplicate charge')
    }

    const withExtra = validateMcpToolArguments({
      toolName: 'refund_customer',
      args: { amount: 12.5, currency: 'USD', extra: 'smuggled' },
      guardrails
    })
    expect(withExtra.ok).toBe(false)
  })

  test('rejects injection-driven over-refunds, invalid enums, and unsafe regexes', () => {
    expect(
      validateMcpToolArguments({
        toolName: 'refund_customer',
        args: { amount: 10000, currency: 'USD' },
        guardrails
      }).ok
    ).toBe(false)
    expect(
      validateMcpToolArguments({
        toolName: 'refund_customer',
        args: { amount: 10, currency: 'BTC' },
        guardrails
      }).ok
    ).toBe(false)
    expect(
      validateMcpToolArguments({
        toolName: 'regex_tool',
        args: { code: 'aaaaaaaa' },
        guardrails: {
          regex_tool: {
            code: { type: 'string', required: true, pattern: '(a+)+$' }
          }
        }
      }).ok
    ).toBe(false)
  })
})
