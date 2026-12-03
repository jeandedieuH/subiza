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
  const visited = new Set<string>()
  const pages: CrawledPage[] = []

  while (queue.length > 0 && pages.length < config.maxPages) {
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
      if (visited.has(link) || queue.length + pages.length >= config.maxPages) continue
      const target = new URL(link)
      const allowedPath = config.includePathPrefix
        ? target.pathname.startsWith(config.includePathPrefix)
        : true
      if (target.origin === finalOrigin && allowedPath)
        queue.push({ url: link, depth: item.depth + 1 })
    }
  }

  return pages
}
