import { safeOutboundFetch } from '@subiza/auth'
import type { UrlCrawlerKbSourceConfig } from '@subiza/shared'
import * as cheerio from 'cheerio'

export interface CrawledPage {
  url: string
  title: string
  markdown: string
}

function normalizeUrl(url: URL): string {
  url.hash = ''
  return url.toString()
}

function htmlToMarkdown(
  html: string,
  pageUrl: string
): { title: string; markdown: string; links: string[] } {
  const $ = cheerio.load(html)
  $(
    'script,style,noscript,svg,iframe,form,nav,footer,header,.cookie-banner,[aria-hidden="true"]'
  ).remove()

  const title = $('title').first().text().trim() || $('h1').first().text().trim() || pageUrl
  const links = new Set<string>()
  $('a[href]').each((_, element) => {
    const href = $(element).attr('href')
    if (!href) return
    try {
      links.add(normalizeUrl(new URL(href, pageUrl)))
    } catch {
      // Ignore malformed links in third-party HTML.
    }
  })

  const root = $('main').first().length > 0 ? $('main').first() : $('body').first()
  const lines: string[] = []

  root.find('h1,h2,h3,h4,h5,h6,p,li,pre,table').each((_, element) => {
    const tagName = element.tagName?.toLowerCase()
    const text = $(element).text().replace(/\s+/g, ' ').trim()
    if (!text) return
    if (/^h[1-6]$/.test(tagName)) {
      const depth = Number(tagName.slice(1))
      lines.push(`${'#'.repeat(depth)} ${text}`)
    } else if (tagName === 'li') {
      lines.push(`- ${text}`)
    } else if (tagName === 'pre') {
      lines.push(`\`\`\`\n${$(element).text().trim()}\n\`\`\``)
    } else {
      lines.push(text)
    }
    lines.push('')
  })

  return {
    title,
    markdown: lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    links: [...links]
  }
}

async function discoverSitemapUrls({
  origin,
  includePathPrefix,
  maxUrls,
  allowlist,
  fetchImpl
}: {
  origin: string
  includePathPrefix?: string | undefined
  maxUrls: number
  allowlist?: string | undefined
  fetchImpl: typeof safeOutboundFetch
}): Promise<string[]> {
  try {
    const { response, bytes } = await fetchImpl(`${origin}/sitemap.xml`, {
      allowlist,
      maxBytes: 1024 * 1024
    })
    if (!response.ok) return []
    const xml = new TextDecoder().decode(bytes)
    const urls: string[] = []
    for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
      if (urls.length >= maxUrls) break
      const raw = match[1]
      if (!raw) continue
      try {
        const parsed = new URL(raw)
        if (parsed.origin !== origin) continue
        if (includePathPrefix && !parsed.pathname.startsWith(includePathPrefix)) continue
        urls.push(normalizeUrl(parsed))
      } catch {
        // Ignore invalid sitemap URL entries.
      }
    }
    return urls
  } catch {
    return []
  }
}

/**
 * Bounded same-origin crawler used only by explicitly configured public sources.
 * Every request and redirect is passed through the SSRF guard.
 */
export async function crawlKbSource({
  config,
  allowlist,
  fetchImpl = safeOutboundFetch
}: {
  config: UrlCrawlerKbSourceConfig
  allowlist?: string | undefined
  fetchImpl?: typeof safeOutboundFetch
}): Promise<CrawledPage[]> {
  const start = new URL(config.startUrl)
  const queue: Array<{ url: string; depth: number }> = [{ url: normalizeUrl(start), depth: 0 }]
  const queued = new Set<string>([normalizeUrl(start)])
  const sitemapUrls = await discoverSitemapUrls({
    origin: start.origin,
    includePathPrefix: config.includePathPrefix,
    maxUrls: config.maxPages,
    allowlist,
    fetchImpl
  })
  for (const url of sitemapUrls) {
    if (queue.length >= config.maxPages) break
    if (queued.has(url)) continue
    queued.add(url)
    queue.push({ url, depth: 1 })
  }

  const visited = new Set<string>()
  const pages: CrawledPage[] = []
  const maxVisits = config.maxPages * 3

  while (queue.length > 0 && pages.length < config.maxPages && visited.size < maxVisits) {
    const item = queue.shift()
    if (!item || visited.has(item.url)) continue
    visited.add(item.url)

    const { response, bytes, finalUrl } = await fetchImpl(item.url, {
      allowlist,
      maxBytes: 2 * 1024 * 1024
    })
    const contentType = response.headers.get('content-type') ?? ''
    if (!response.ok || !contentType.includes('text/html')) continue

    const parsed = htmlToMarkdown(new TextDecoder().decode(bytes), finalUrl)
    if (parsed.markdown.length > 80) {
      pages.push({ url: finalUrl, title: parsed.title, markdown: parsed.markdown })
    }

    if (item.depth >= config.maxDepth) continue
    const finalOrigin = new URL(finalUrl).origin
    for (const link of parsed.links) {
      if (visited.has(link) || queued.has(link) || queue.length + pages.length >= config.maxPages)
        continue
      const target = new URL(link)
      const allowedPath = config.includePathPrefix
        ? target.pathname.startsWith(config.includePathPrefix)
        : true
      if (target.origin === finalOrigin && allowedPath) {
        queued.add(link)
        queue.push({ url: link, depth: item.depth + 1 })
      }
    }
  }

  return pages
}
