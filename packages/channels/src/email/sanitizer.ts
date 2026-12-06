import { EMAIL_TOKENS } from '@subiza/shared/design-tokens'

export interface SanitizeEmailHtmlOptions {
  blockRemoteTrackingPixels?: boolean | undefined
}

const DANGEROUS_WITH_BODY_REGEX =
  /<\s*(script|style|iframe|object|embed|form|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi

const DANGEROUS_VOID_REGEX =
  /<\s*(script|style|iframe|object|embed|form|input|textarea|select|button|svg|math|link|meta|base|noscript|template)\b[^>]*\/?>/gi

const ALLOWED_TAGS = new Set([
  'a',
  'article',
  'aside',
  'b',
  'blockquote',
  'br',
  'code',
  'del',
  'details',
  'div',
  'em',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'i',
  'img',
  'ins',
  'li',
  'main',
  'mark',
  'nav',
  'ol',
  'p',
  'pre',
  's',
  'section',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'time',
  'tr',
  'u',
  'ul'
])

const VOID_TAGS = new Set(['br', 'hr', 'img'])

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#([0-9]+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isSafeUrl(rawUrl: string, allowedSchemes: ReadonlySet<string>): string | null {
  const decoded = decodeHtmlEntities(rawUrl)
  // Strip ASCII control chars & whitespace used to evade scheme checks (e.g. "java\tscript:")
  let stripped = ''
  for (let i = 0; i < decoded.length; i += 1) {
    const code = decoded.charCodeAt(i)
    if (code > 0x20 && code !== 0x7f) {
      stripped += decoded[i]
    }
  }
  const trimmed = stripped.trim()
  if (!trimmed) return null

  const colonIdx = trimmed.indexOf(':')
  if (colonIdx === -1) {
    // Reject protocol-relative //evil.com and relative URLs in email bodies
    return null
  }
  const scheme = trimmed.slice(0, colonIdx).toLowerCase()
  if (!allowedSchemes.has(scheme)) return null
  return trimmed
}

const SAFE_LINK_SCHEMES = new Set(['http', 'https', 'mailto'])
const SAFE_IMG_SCHEMES = new Set(['http', 'https', 'cid'])

const ATTR_REGEX = /([a-zA-Z0-9_:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseAttributes(rawAttrs: string): Map<string, string> {
  const map = new Map<string, string>()
  ATTR_REGEX.lastIndex = 0
  let match = ATTR_REGEX.exec(rawAttrs)
  while (match !== null) {
    const name = match[1]?.toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (name && !name.startsWith('on')) {
      map.set(name, value)
    }
    match = ATTR_REGEX.exec(rawAttrs)
  }
  return map
}

function isTrackingPixel(attrs: Map<string, string>): boolean {
  const w = attrs.get('width')?.trim()
  const h = attrs.get('height')?.trim()
  const isOneByOne = (w === '1' || w === '0') && (h === '1' || h === '0')
  const src = attrs.get('src') ?? ''
  if (isOneByOne && /^https?:/i.test(src)) return true
  return false
}

function sanitizeTag(rawTag: string, options: SanitizeEmailHtmlOptions): string {
  const closingMatch = /^<\s*\/\s*([a-zA-Z0-9-]+)\s*>$/.exec(rawTag)
  if (closingMatch) {
    const tag = closingMatch[1]?.toLowerCase() ?? ''
    if (!ALLOWED_TAGS.has(tag) || VOID_TAGS.has(tag)) return ''
    return `</${tag}>`
  }

  const openMatch = /^<\s*([a-zA-Z0-9-]+)([\s\S]*?)\/?\s*>$/.exec(rawTag)
  if (!openMatch) return ''

  const tag = openMatch[1]?.toLowerCase() ?? ''
  if (!ALLOWED_TAGS.has(tag)) return ''

  const attrs = parseAttributes(openMatch[2] ?? '')
  const outAttrs: string[] = []

  if (tag === 'a') {
    const safeHref = isSafeUrl(attrs.get('href') ?? '', SAFE_LINK_SCHEMES)
    if (safeHref) {
      outAttrs.push(`href="${escapeHtml(safeHref)}"`)
      outAttrs.push('rel="noopener noreferrer nofollow"')
      outAttrs.push('target="_blank"')
    }
  } else if (tag === 'img') {
    if (options.blockRemoteTrackingPixels && isTrackingPixel(attrs)) {
      return ''
    }
    const safeSrc = isSafeUrl(attrs.get('src') ?? '', SAFE_IMG_SCHEMES)
    if (!safeSrc) return ''
    outAttrs.push(`src="${escapeHtml(safeSrc)}"`)
    const alt = attrs.get('alt')
    if (alt) outAttrs.push(`alt="${escapeHtml(alt)}"`)
    const width = attrs.get('width')
    if (width && /^\d{1,4}$/.test(width)) outAttrs.push(`width="${width}"`)
    const height = attrs.get('height')
    if (height && /^\d{1,4}$/.test(height)) outAttrs.push(`height="${height}"`)
  } else if (tag === 'blockquote') {
    const typeAttr = attrs.get('type')
    if (typeAttr === 'cite') outAttrs.push('type="cite"')
    const cls = attrs.get('class')
    if (cls === 'gmail_quote') outAttrs.push('class="gmail_quote"')
  } else if (tag === 'div') {
    const cls = attrs.get('class')
    if (cls === 'gmail_quote') outAttrs.push('class="gmail_quote"')
    const id = attrs.get('id')
    if (id === 'divRplyFwdMsg') outAttrs.push('id="divRplyFwdMsg"')
  } else if (tag === 'td' || tag === 'th') {
    const colspan = attrs.get('colspan')
    if (colspan && /^\d{1,2}$/.test(colspan)) outAttrs.push(`colspan="${colspan}"`)
    const rowspan = attrs.get('rowspan')
    if (rowspan && /^\d{1,2}$/.test(rowspan)) outAttrs.push(`rowspan="${rowspan}"`)
  }

  const attrString = outAttrs.length > 0 ? ` ${outAttrs.join(' ')}` : ''
  return `<${tag}${attrString}>`
}

/**
 * Sanitizes inbound HTML email content using a strict tag/attribute/URI allowlist.
 * Strips scripts, iframes, styles, SVG/MathML, event handlers, and unsafe URI schemes.
 */
export function sanitizeEmailHtml(
  rawHtml: string,
  options: SanitizeEmailHtmlOptions = { blockRemoteTrackingPixels: true }
): string {
  if (!rawHtml) return ''

  // Remove HTML comments and dangerous tags with their bodies iteratively to prevent nesting bypasses
  let cleaned = rawHtml.replace(/<!--[\s\S]*?-->/g, '')
  let prev = ''
  while (cleaned !== prev) {
    prev = cleaned
    cleaned = cleaned.replace(DANGEROUS_WITH_BODY_REGEX, '')
    cleaned = cleaned.replace(DANGEROUS_VOID_REGEX, '')
  }

  return cleaned.replace(/<[^>]+>/g, (tag) => sanitizeTag(tag, options)).trim()
}

/**
 * Converts sanitized email HTML into readable plain Markdown for timeline display.
 */
export function htmlToPlainMarkdown(sanitizedHtml: string): string {
  if (!sanitizedHtml) return ''

  const text = sanitizedHtml
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '- ')
    .replace(/<\s*hr\s*\/?>/gi, '\n---\n')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const cleanLabel = label.replace(/<[^>]+>/g, '').trim()
      if (!cleanLabel || cleanLabel === href) return href
      return `[${cleanLabel}](${href})`
    })
    .replace(/<[^>]+>/g, '')

  return decodeHtmlEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function renderInlineMarkdown(escapedText: string): string {
  const codeSpans: string[] = []
  const withCodePlaceholders = escapedText.replace(/`([^`]+)`/g, (_, inner: string) => {
    const token = `\u0000CODE_${codeSpans.length}\u0000`
    codeSpans.push(
      `<code style="background:${EMAIL_TOKENS.codeBackground};padding:1px 4px;border-radius:3px;font-family:monospace;font-size:12px;">${inner}</code>`
    )
    return token
  })

  const formatted = withCodePlaceholders
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, rawUrl: string) => {
      const safe = isSafeUrl(rawUrl, SAFE_LINK_SCHEMES)
      if (!safe) return label
      return `<a href="${escapeHtml(safe)}" rel="noopener noreferrer nofollow" target="_blank" style="color:${EMAIL_TOKENS.link};text-decoration:underline;">${label}</a>`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')

  // biome-ignore lint/suspicious/noControlCharactersInRegex: NUL byte delimiters cannot appear in escaped text input.
  return formatted.replace(/\u0000CODE_(\d+)\u0000/g, (_, indexText: string) => {
    return codeSpans[Number(indexText)] ?? ''
  })
}

/**
 * Renders agent Markdown replies into safe HTML fragments before wrapping in React Email.
 */
export function markdownToSafeHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n').trim()
  if (!normalized) return ''

  const blocks = normalized.split(/\n{2,}/)
  const htmlBlocks: string[] = []

  for (const block of blocks) {
    const trimmed = block.trim()
    if (!trimmed) continue

    if (trimmed.startsWith('```') && trimmed.endsWith('```')) {
      const inner = trimmed.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')
      htmlBlocks.push(
        `<pre style="background:${EMAIL_TOKENS.codeBackground};padding:12px;border-radius:6px;overflow-x:auto;font-family:monospace;font-size:12px;line-height:1.5;"><code>${escapeHtml(inner)}</code></pre>`
      )
      continue
    }

    const lines = trimmed.split('\n')
    if (lines.every((line) => /^\s*[-*]\s+/.test(line))) {
      const items = lines
        .map(
          (line) => `<li>${renderInlineMarkdown(escapeHtml(line.replace(/^\s*[-*]\s+/, '')))}</li>`
        )
        .join('')
      htmlBlocks.push(`<ul style="margin:0 0 12px;padding-left:20px;">${items}</ul>`)
      continue
    }

    if (lines.every((line) => line.startsWith('>'))) {
      const quoteContent = lines
        .map((line) => renderInlineMarkdown(escapeHtml(line.replace(/^>\s?/, ''))))
        .join('<br />')
      htmlBlocks.push(
        `<blockquote style="margin:0 0 12px;padding-left:12px;border-left:3px solid ${EMAIL_TOKENS.quoteBorder};color:${EMAIL_TOKENS.mutedText};">${quoteContent}</blockquote>`
      )
      continue
    }

    const paragraph = lines.map((line) => renderInlineMarkdown(escapeHtml(line))).join('<br />')
    htmlBlocks.push(`<p style="margin:0 0 12px;line-height:1.6;">${paragraph}</p>`)
  }

  return htmlBlocks.join('')
}
