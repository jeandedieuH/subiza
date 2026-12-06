export interface PiiRedactionResult {
  text: string
  placeholders: Record<string, string>
}

export interface RedactPiiInput {
  text: string
  includeEmails?: boolean | undefined
  includePhones?: boolean | undefined
  placeholders?: Record<string, string> | undefined
}

function luhnCheck(digits: string): boolean {
  let sum = 0
  let doubleDigit = false
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let value = Number(digits[index])
    if (doubleDigit) {
      value *= 2
      if (value > 9) value -= 9
    }
    sum += value
    doubleDigit = !doubleDigit
  }
  return sum % 10 === 0
}

function replaceMatches(
  input: string,
  pattern: RegExp,
  type: string,
  placeholders: Record<string, string>,
  startText: string,
  validate?: (match: string) => boolean
): string {
  let output = startText
  for (const match of input.matchAll(pattern)) {
    const raw = match[0]
    if (!raw || (validate && !validate(raw))) continue
    const existing = Object.entries(placeholders).find(([, value]) => value === raw)?.[0]
    const placeholder = existing ?? `[${type}_${Object.keys(placeholders).length + 1}]`
    placeholders[placeholder] = raw
    output = output.split(raw).join(placeholder)
  }
  return output
}

/**
 * Reversible pre-LLM redactor. The mapping never leaves the server; only the
 * placeholder-bearing prompt is sent to external BYOK providers.
 */
export function redactPii({
  text,
  includeEmails = true,
  includePhones = true,
  placeholders = {}
}: RedactPiiInput): PiiRedactionResult {
  let output = text

  if (includeEmails) {
    output = replaceMatches(
      output,
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      'EMAIL',
      placeholders,
      output
    )
  }

  output = replaceMatches(
    output,
    /\b(?:bearer|api[_-]?key|access[_-]?token)\s*[:=]?\s*[A-Za-z0-9_.-]{16,}\b/gi,
    'SECRET',
    placeholders,
    output
  )

  output = replaceMatches(
    output,
    /\b(?:sk-[A-Za-z0-9_-]{16,}|[rp]k_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g,
    'SECRET',
    placeholders,
    output
  )

  output = replaceMatches(output, /\b\d{3}-\d{2}-\d{4}\b/g, 'SSN', placeholders, output)

  output = replaceMatches(
    output,
    /\b(?:\d[ -]*?){13,19}\b/g,
    'CARD',
    placeholders,
    output,
    (match) => luhnCheck(match.replace(/\D/g, ''))
  )

  if (includePhones) {
    output = replaceMatches(
      output,
      /(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)/g,
      'PHONE',
      placeholders,
      output,
      (match) => {
        const digits = match.replace(/\D/g, '')
        return digits.length >= 8 && digits.length <= 15 && !luhnCheck(digits)
      }
    )
  }

  return { text: output, placeholders }
}

export function restorePii({
  text,
  placeholders
}: {
  text: string
  placeholders: Record<string, string>
}): string {
  let output = text
  for (const [placeholder, value] of Object.entries(placeholders)) {
    output = output.split(placeholder).join(value)
  }
  return output
}

function redactRecursive(
  value: unknown,
  includeEmails: boolean | undefined,
  includePhones: boolean | undefined,
  placeholders: Record<string, string>,
  depth = 0
): unknown {
  if (depth > 20) return value
  if (typeof value === 'string') {
    return redactPii({ text: value, includeEmails, includePhones, placeholders }).text
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      redactRecursive(item, includeEmails, includePhones, placeholders, depth + 1)
    )
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        redactRecursive(item, includeEmails, includePhones, placeholders, depth + 1)
      ])
    )
  }
  return value
}

export function redactRecord({
  value,
  includeEmails,
  includePhones,
  placeholders = {}
}: {
  value: unknown
  includeEmails?: boolean | undefined
  includePhones?: boolean | undefined
  placeholders?: Record<string, string> | undefined
}): PiiRedactionResult & { value: unknown } {
  const redactedValue = redactRecursive(value, includeEmails, includePhones, placeholders)
  return {
    text: JSON.stringify(redactedValue),
    placeholders,
    value: redactedValue
  }
}
