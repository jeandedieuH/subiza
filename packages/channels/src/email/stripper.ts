export interface StrippedEmailContent {
  body: string
  quoted: string
  signature: string
}

const QUOTE_DELIMITER_PATTERNS: ReadonlyArray<RegExp> = [
  // Gmail / Apple Mail: "On Mon, Jan 1, 2026 at 10:00 AM Alice <alice@example.com> wrote:"
  /^On\s+.+wrote:\s*$/i,
  // Localized / multi-line Apple Mail or Gmail header start
  /^On\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d{1,2}|[A-Z][a-z]{2,8})[\s\S]{0,160}$/i,
  // Outlook English & common separators
  /^-{2,}\s*Original Message\s*-{2,}\s*$/i,
  /^_{10,}\s*$/,
  /^Begin forwarded message:\s*$/i
]

const SIGNATURE_START_PATTERNS: ReadonlyArray<RegExp> = [
  /^--\s*$/,
  /^Sent from my (?:iPhone|iPad|iPod|Galaxy|Pixel|Android).*$/i,
  /^Get Outlook for (?:iOS|Android|Mac|Windows).*$/i,
  /^Sent from Mail for Windows.*$/i
]

function isOutlookHeaderBlock(lines: string[], startIndex: number): boolean {
  const current = lines[startIndex]?.trim() ?? ''
  if (!/^From:\s+/i.test(current)) return false

  let sawSentOrDate = false
  let sawToOrSubject = false
  const limit = Math.min(lines.length, startIndex + 6)
  for (let i = startIndex + 1; i < limit; i += 1) {
    const line = lines[i]?.trim() ?? ''
    if (/^(Sent|Date):\s+/i.test(line)) sawSentOrDate = true
    if (/^(To|Subject):\s+/i.test(line)) sawToOrSubject = true
  }
  return sawSentOrDate && sawToOrSubject
}

function isMultiLineOnWrote(lines: string[], startIndex: number): boolean {
  const line = lines[startIndex]?.trim() ?? ''
  if (!/^On\s+/i.test(line)) return false
  if (/wrote:\s*$/i.test(line)) return true

  // Gmail & Apple Mail often wrap "On ..., Alice <alice@example.com>\nwrote:" across 2 lines
  const nextLine = lines[startIndex + 1]?.trim() ?? ''
  return /\bwrote:\s*$/i.test(nextLine)
}

/**
 * Strips quoted reply threads and trailing signatures from Gmail, Outlook, and Apple Mail bodies
 * so inbox timelines remain clean and scannable.
 */
export function stripQuotedReplyAndSignature(rawText: string): StrippedEmailContent {
  const normalized = rawText.replace(/\r\n/g, '\n').trim()
  if (!normalized) {
    return { body: '', quoted: '', signature: '' }
  }

  const lines = normalized.split('\n')
  let quoteStartIdx = lines.length

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    if (
      QUOTE_DELIMITER_PATTERNS[0]?.test(trimmed) ||
      QUOTE_DELIMITER_PATTERNS[2]?.test(trimmed) ||
      QUOTE_DELIMITER_PATTERNS[3]?.test(trimmed) ||
      QUOTE_DELIMITER_PATTERNS[4]?.test(trimmed) ||
      isMultiLineOnWrote(lines, i) ||
      isOutlookHeaderBlock(lines, i)
    ) {
      quoteStartIdx = i
      break
    }

    // Two or more consecutive '>' quoted lines near the end
    if (trimmed.startsWith('>')) {
      const remaining = lines.slice(i).every((l) => l.trim() === '' || l.trim().startsWith('>'))
      if (remaining) {
        quoteStartIdx = i
        break
      }
    }
  }

  const beforeQuoteLines = lines.slice(0, quoteStartIdx)
  const quotedLines = lines.slice(quoteStartIdx)

  let sigStartIdx = beforeQuoteLines.length
  for (let i = 0; i < beforeQuoteLines.length; i += 1) {
    const line = beforeQuoteLines[i] ?? ''
    const trimmed = line.trimEnd()
    if (SIGNATURE_START_PATTERNS.some((pattern) => pattern.test(trimmed))) {
      sigStartIdx = i
      break
    }
  }

  const body = beforeQuoteLines.slice(0, sigStartIdx).join('\n').trim()
  const signature = beforeQuoteLines.slice(sigStartIdx).join('\n').trim()
  const quoted = quotedLines.join('\n').trim()

  // Never erase the entire message if stripping removed everything (e.g. inline-only reply)
  if (!body) {
    return {
      body: normalized,
      quoted: '',
      signature: ''
    }
  }

  return { body, quoted, signature }
}

/**
 * Removes common HTML quote containers (Gmail `.gmail_quote`, Outlook `#divRplyFwdMsg`,
 * Apple Mail `<blockquote type="cite">`) from already-sanitized HTML.
 */
export function stripHtmlQuotedBlocks(sanitizedHtml: string): string {
  if (!sanitizedHtml) return ''

  return sanitizedHtml
    .replace(/<div[^>]*class="gmail_quote"[^>]*>[\s\S]*$/i, '')
    .replace(/<div[^>]*id="divRplyFwdMsg"[^>]*>[\s\S]*$/i, '')
    .replace(/<blockquote[^>]*type="cite"[^>]*>[\s\S]*?<\/blockquote>/gi, '')
    .replace(/<blockquote[^>]*class="gmail_quote"[^>]*>[\s\S]*?<\/blockquote>/gi, '')
    .trim()
}
