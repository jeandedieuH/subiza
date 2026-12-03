export interface PiiRedactionResult {
  text: string
  placeholders: Record<string, string>
}

export interface RedactPiiInput {
  text: string
  includeEmails?: boolean | undefined
  includePhones?: boolean | undefined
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
  includePhones = true
}: RedactPiiInput): PiiRedactionResult {
  const placeholders: Record<string, string> = {}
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

export function redactRecord({
  value,
  includeEmails,
  includePhones
}: {
  value: unknown
  includeEmails?: boolean | undefined
  includePhones?: boolean | undefined
}): PiiRedactionResult & { value: unknown } {
  const serialized = JSON.stringify(value)
  const redacted = redactPii({ text: serialized, includeEmails, includePhones })
  return {
    ...redacted,
    value: JSON.parse(redacted.text) as unknown
  }
}
