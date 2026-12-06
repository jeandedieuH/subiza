import { z } from 'zod'

const ALLOWED_HTTP_PROTOCOLS = new Set(['http:', 'https:'])
const ALLOWED_HREF_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function isHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return ALLOWED_HTTP_PROTOCOLS.has(parsed.protocol)
  } catch {
    return false
  }
}

/**
 * Restricts URL inputs to http/https schemes so javascript:, data:, vbscript:,
 * and file: payloads are rejected at schema validation boundaries.
 */
export const httpUrlSchema = z
  .string()
  .url()
  .refine(isHttpUrl, { message: 'URL must use http:// or https://' })

/**
 * Validates href values rendered in UI links. Allows http:, https:, and mailto:
 * while blocking javascript:, data:, vbscript:, and malformed URLs.
 */
export function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    return ALLOWED_HREF_PROTOCOLS.has(parsed.protocol) ? trimmed : null
  } catch {
    return null
  }
}
