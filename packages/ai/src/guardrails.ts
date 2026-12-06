import type { McpGuardrailRule } from '@subiza/shared'
import { z } from 'zod'

const NESTED_QUANTIFIER_RE =
  /\((?:[^()\\]|\\.)*(?:[+*]|\{\d+,?\d*\})(?:[^()\\]|\\.)*\)(?:[+*?]|\{\d+,?\d*\})/

function compileSafeRegex(pattern: string): RegExp | null {
  if (pattern.length > 256 || NESTED_QUANTIFIER_RE.test(pattern)) return null
  try {
    return new RegExp(pattern)
  } catch {
    return null
  }
}

function baseSchema(rule: McpGuardrailRule): z.ZodTypeAny {
  switch (rule.type) {
    case 'number': {
      let schema = z.number()
      if (rule.integer) schema = schema.int()
      if (rule.min !== undefined) schema = schema.min(rule.min)
      if (rule.max !== undefined) schema = schema.max(rule.max)
      return schema
    }
    case 'boolean':
      return z.boolean()
    case 'array': {
      let schema = z.array(z.unknown())
      const maxItems = Math.min(rule.maxItems ?? 1000, 1000)
      schema = schema.max(maxItems)
      if (rule.min !== undefined) schema = schema.min(rule.min)
      return schema
    }
    case 'object':
      return z.record(z.string(), z.unknown())
    default: {
      let schema = z.string().max(Math.min(rule.max ?? 10_000, 50_000))
      if (rule.min !== undefined) schema = schema.min(rule.min)
      if (rule.pattern) {
        const regex = compileSafeRegex(rule.pattern)
        if (!regex) {
          throw new Error('MCP guardrail regex pattern is invalid or unsafe')
        }
        schema = schema.regex(regex)
      }
      return schema
    }
  }
}

export function compileMcpArgGuardrails(rules: Record<string, McpGuardrailRule>): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const [name, rule] of Object.entries(rules)) {
    let schema = baseSchema(rule)
    if (rule.enum && rule.enum.length > 0) {
      const allowed = rule.enum
      schema = schema.refine((value) => allowed.some((item) => Object.is(item, value)), {
        message: `Value must be one of: ${allowed.map((item) => JSON.stringify(item)).join(', ')}`
      })
    }
    shape[name] = rule.required ? schema : schema.optional()
  }
  return z.object(shape).strict()
}

/**
 * Server-side last line of defense against indirect prompt injection. Even a
 * correctly-shaped malicious LLM tool call cannot exceed these Zod bounds.
 */
export function validateMcpToolArguments({
  toolName,
  args,
  guardrails
}: {
  toolName: string
  args: Record<string, unknown>
  guardrails: Record<string, Record<string, McpGuardrailRule> | undefined>
}): { ok: true; arguments: Record<string, unknown> } | { ok: false; error: string } {
  const rules = guardrails[toolName]
  if (!rules || Object.keys(rules).length === 0) return { ok: true, arguments: args }

  try {
    const result = compileMcpArgGuardrails(rules).safeParse(args)
    if (!result.success) {
      return {
        ok: false,
        error: `MCP arguments rejected by guardrails: ${result.error.issues
          .map((issue) => `${issue.path.join('.') || 'arguments'} ${issue.message}`)
          .join('; ')}`
      }
    }
    return { ok: true, arguments: result.data as Record<string, unknown> }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Invalid MCP guardrail rule'
    }
  }
}
