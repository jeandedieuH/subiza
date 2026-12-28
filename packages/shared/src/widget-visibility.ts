/**
 * Lightweight, zero-dependency URL/path visibility matcher shared between the
 * widget loader (`< 3.5 KB` gzip budget), server normalization, and the
 * dashboard's live URL tester.
 *
 * Uses linear-time `*` wildcard matching (no user-supplied RegExp, zero ReDoS).
 */

export const WIDGET_VISIBILITY_MODES = ['all', 'exclude', 'include'] as const
export type WidgetVisibilityMode = (typeof WIDGET_VISIBILITY_MODES)[number]

export interface WidgetVisibilityConfig {
  mode: WidgetVisibilityMode
  patterns: string[]
}

export interface WidgetVisibilityEvaluation {
  /** Whether the floating launcher button should be shown for the given URL. */
  visible: boolean
  /** First configured rule that matched the URL, if any. */
  matchedPattern: string | null
}

/** Browser `Location`-compatible shape accepted by `evaluateWidgetLocation`. */
export interface WidgetLocationLike {
  host: string
  hostname: string
  pathname: string
  search: string
  /** False when testing a relative path without a host in the dashboard tester. */
  hasHost?: boolean
}

export const DEFAULT_WIDGET_VISIBILITY: WidgetVisibilityConfig = {
  mode: 'all',
  patterns: []
}

const FALLBACK_ORIGIN = 'https://subiza.invalid'

/** Iterative two-pointer `*` wildcard matcher (no RegExp allocation, zero ReDoS). */
function matchWildcard(pattern: string, value: string): boolean {
  let p = 0
  let v = 0
  let star = -1
  let match = 0

  while (v < value.length) {
    if (p < pattern.length && pattern[p] === value[v]) {
      p += 1
      v += 1
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p
      p += 1
      match = v
    } else if (star !== -1) {
      p = star + 1
      match += 1
      v = match
    } else {
      return false
    }
  }

  while (p < pattern.length && pattern[p] === '*') p += 1
  return p === pattern.length
}

function stripSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}

/**
 * Detects whether a rule specifies a host (e.g. `docs.example.com/api/*`,
 * `*.example.com`, `https://app.example.com/billing`, `localhost:3000/app`).
 */
export function isHostQualifiedVisibilityPattern(rawPattern: string): boolean {
  const p = rawPattern.trim().toLowerCase()
  if (!p || p[0] === '/' || p[0] === '?') return false
  if (/^https?:\/\//.test(p)) return true
  const seg = p.split(/[/?#]/, 1)[0] ?? ''
  return seg.includes('.') || seg === 'localhost' || seg.startsWith('localhost:')
}

function matchPath(rawPath: string, pathname: string, search: string): boolean {
  const clean = rawPath.split('#', 1)[0] ?? ''
  const qi = clean.indexOf('?')
  const pathPart = qi === -1 ? clean : clean.slice(0, qi)
  const prefixed = pathPart[0] === '/' || pathPart[0] === '*' ? pathPart : `/${pathPart}`
  const normPath = stripSlash(prefixed)
  return qi === -1
    ? matchWildcard(normPath, pathname)
    : matchWildcard(normPath + clean.slice(qi), pathname + search)
}

function matchLocationPattern(rawPattern: string, loc: WidgetLocationLike): boolean {
  const p = rawPattern.trim().toLowerCase()
  if (!p) return false

  const pathname = stripSlash((loc.pathname || '/').toLowerCase())
  const search = (loc.search || '').toLowerCase()

  if (isHostQualifiedVisibilityPattern(p)) {
    if (loc.hasHost === false) return false
    const rest = p.replace(/^https?:\/\//, '')
    const slash = rest.indexOf('/')
    const hostPat = slash === -1 ? rest : rest.slice(0, slash)
    const targetHost = (hostPat.includes(':') ? loc.host : loc.hostname).toLowerCase()
    if (!matchWildcard(hostPat, targetHost)) return false
    // Host-only rule (e.g. `checkout.example.com`) matches every path on that host.
    return slash === -1 || matchPath(rest.slice(slash), pathname, search)
  }

  return matchPath(p, pathname, search)
}

/**
 * Evaluates workspace visibility rules directly against a `Location`-like object.
 * Imported by the widget loader so URL string parsing stays tree-shaken out of
 * the size-critical `loader.js` bundle.
 */
export function evaluateWidgetLocation(
  config: Partial<WidgetVisibilityConfig> | null | undefined,
  loc: WidgetLocationLike
): WidgetVisibilityEvaluation {
  const mode = config?.mode
  if (!mode || mode === 'all') return { visible: true, matchedPattern: null }

  let matchedPattern: string | null = null
  for (const pattern of config?.patterns ?? []) {
    if (matchLocationPattern(pattern, loc)) {
      matchedPattern = pattern
      break
    }
  }

  return {
    visible: mode === 'exclude' ? matchedPattern === null : matchedPattern !== null,
    matchedPattern
  }
}

function parseTargetUrl(rawUrl: string): WidgetLocationLike | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let hasHost = false
  let candidate = trimmed

  if (trimmed[0] === '/' || trimmed[0] === '?') {
    hasHost = false
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    hasHost = true
  } else {
    const seg = trimmed.split(/[/?#]/, 1)[0] ?? ''
    const lowerSeg = seg.toLowerCase()
    if (seg.includes('.') || lowerSeg === 'localhost' || lowerSeg.startsWith('localhost:')) {
      hasHost = true
      candidate = `https://${trimmed}`
    } else {
      hasHost = false
      candidate = `/${trimmed}`
    }
  }

  try {
    const parsed = new URL(candidate, FALLBACK_ORIGIN)
    return {
      hasHost,
      hostname: hasHost ? parsed.hostname : '',
      host: hasHost ? parsed.host : '',
      pathname: parsed.pathname || '/',
      search: parsed.search
    }
  } catch {
    return null
  }
}

/**
 * Tests whether a single visibility rule pattern matches a page URL or path.
 *
 * Supported formats:
 * - Exact path: `/checkout`, `/login` (trailing slashes normalized)
 * - Wildcard path: `/checkout/*`, `/app*`, `*\/embed\/*`
 * - Query-aware path: `/pricing?embed=1`
 * - Host-qualified: `docs.example.com/*`, `*.staging.example.com`, `https://app.example.com/billing/*`
 */
export function matchesWidgetVisibilityPattern(rawPattern: string, rawUrl: string): boolean {
  const loc = parseTargetUrl(rawUrl)
  return loc ? matchLocationPattern(rawPattern, loc) : false
}

/**
 * Evaluates workspace page visibility rules against a URL or path string.
 * Used by the dashboard's live URL tester and unit tests.
 */
export function evaluateWidgetVisibility(
  config: Partial<WidgetVisibilityConfig> | null | undefined,
  url: string
): WidgetVisibilityEvaluation {
  const mode = config?.mode
  if (!mode || mode === 'all') return { visible: true, matchedPattern: null }
  const loc = parseTargetUrl(url)
  if (!loc) return { visible: mode === 'exclude', matchedPattern: null }
  return evaluateWidgetLocation(config, loc)
}

/** Normalizes persisted or user-supplied visibility config (trims & deduplicates rules). */
export function normalizeWidgetVisibility(
  config?: Partial<WidgetVisibilityConfig> | null
): WidgetVisibilityConfig {
  const mode: WidgetVisibilityMode =
    config?.mode === 'exclude' || config?.mode === 'include' ? config.mode : 'all'
  const seen = new Set<string>()
  const patterns: string[] = []
  for (const raw of config?.patterns ?? []) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const dedupeKey = trimmed.toLowerCase()
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    patterns.push(trimmed)
    if (patterns.length >= 50) break
  }
  return { mode, patterns }
}
