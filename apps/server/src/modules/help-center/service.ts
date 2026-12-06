import type { SubizaAuth } from '@subiza/auth'
import {
  and,
  asc,
  type DbClients,
  desc,
  eq,
  kbArticles,
  kbCollections,
  workspaces
} from '@subiza/db'
import { renderMarkdownToSafeHtml } from '@subiza/kb'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { requireWorkspaceAccess } from '../workspaces/service'

interface CacheEntry {
  body: string
  etag: string
  expiresAt: number
}

const pageCache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 10_000
const MAX_CACHE_ENTRIES = 500
const RTL_LOCALES = new Set(['ar', 'he', 'fa', 'ur'])
let invalidationPublisher: ((workspaceId: string) => void) | null = null

function getCachedPage(cacheKey: string): CacheEntry | null {
  const entry = pageCache.get(cacheKey)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    pageCache.delete(cacheKey)
    return null
  }
  pageCache.delete(cacheKey)
  pageCache.set(cacheKey, entry)
  return entry
}

function setCachedPage(cacheKey: string, entry: CacheEntry): void {
  if (pageCache.has(cacheKey)) {
    pageCache.delete(cacheKey)
  } else if (pageCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = pageCache.keys().next().value
    if (oldestKey !== undefined) pageCache.delete(oldestKey)
  }
  pageCache.set(cacheKey, entry)
}

function computeHelpEtag({
  workspaceUpdatedAt,
  collections,
  articles,
  cacheKey
}: {
  workspaceUpdatedAt: Date | null | undefined
  collections: Array<{ updatedAt: Date }>
  articles: Array<{ updatedAt: Date }>
  cacheKey: string
}): string {
  let maxMs = workspaceUpdatedAt?.getTime?.() ?? 0
  for (const collection of collections) {
    const ms = collection.updatedAt.getTime()
    if (ms > maxMs) maxMs = ms
  }
  for (const article of articles) {
    const ms = article.updatedAt.getTime()
    if (ms > maxMs) maxMs = ms
  }
  return `W/"${maxMs}:${cacheKey}"`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function shell({
  title,
  children,
  description,
  lang = 'en',
  ogUrl,
  homeHref = '.'
}: {
  title: string
  description?: string
  lang?: string
  ogUrl?: string
  homeHref?: string
  children: React.ReactNode
}) {
  const baseLang = (lang || 'en').split('-')[0]?.toLowerCase() ?? 'en'
  const dir = RTL_LOCALES.has(baseLang) ? 'rtl' : 'ltr'
  return React.createElement(
    'html',
    { lang: lang || 'en', dir },
    React.createElement(
      'head',
      null,
      React.createElement('meta', { charSet: 'utf-8' }),
      React.createElement('meta', {
        name: 'viewport',
        content: 'width=device-width,initial-scale=1'
      }),
      React.createElement('title', null, title),
      description
        ? React.createElement('meta', { name: 'description', content: description })
        : null,
      React.createElement('meta', { property: 'og:title', content: title }),
      description
        ? React.createElement('meta', { property: 'og:description', content: description })
        : null,
      React.createElement('meta', { property: 'og:type', content: 'website' }),
      ogUrl ? React.createElement('meta', { property: 'og:url', content: ogUrl }) : null,
      React.createElement(
        'style',
        null,
        'body{font-family:Inter,system-ui,sans-serif;margin:0;color:#17202a;background:#fff}main{max-width:920px;margin:auto;padding:48px 24px}a{color:#155eef;text-decoration:none}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.card{border:1px solid #e5e7eb;border-radius:12px;padding:18px}.muted{color:#667085}.article{line-height:1.7}.article pre{overflow:auto;padding:16px;border-radius:10px;background:#101828;color:#f9fafb}.article img{max-width:100%}header{border-bottom:1px solid #e5e7eb;padding:16px 24px;font-weight:700}'
      )
    ),
    React.createElement(
      'body',
      null,
      React.createElement('header', null, React.createElement('a', { href: homeHref }, title)),
      React.createElement('main', null, children)
    )
  )
}

async function resolveWorkspace(dbClients: DbClients, slugOrDomain: string, byDomain: boolean) {
  const [workspace] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(eq(byDomain ? workspaces.customDomain : workspaces.slug, slugOrDomain))
    .limit(1)
  return workspace
}

async function canReadPrivate({
  auth,
  dbClients,
  request,
  workspaceId
}: {
  auth: SubizaAuth
  dbClients: DbClients
  request: Request
  workspaceId: string
}) {
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null)
  if (!session) return false
  return Boolean(
    await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId: session.user.id,
      requiredRole: 'viewer'
    })
  )
}

async function loadHelpData(dbClients: DbClients, workspaceId: string, includePrivate: boolean) {
  return dbClients.adminDb.transaction(async (tx) => {
    const collections = await tx
      .select()
      .from(kbCollections)
      .where(eq(kbCollections.workspaceId, workspaceId))
      .orderBy(asc(kbCollections.sortOrder), asc(kbCollections.title))
    const visibleCollections = collections.filter(
      (collection) => includePrivate || collection.visibility === 'public'
    )
    const visibleCollectionIds = new Set(visibleCollections.map((collection) => collection.id))
    const articles = await tx
      .select()
      .from(kbArticles)
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.status, 'published')))
      .orderBy(desc(kbArticles.publishedAt))
      .limit(500)
    return {
      collections: visibleCollections,
      articles: articles.filter((article) => visibleCollectionIds.has(article.collectionId))
    }
  })
}

export interface HelpRenderResult {
  status: number
  body: string
  contentType?: string
  etag?: string
  cacheControl?: string
  vary?: string
}

/** React SSR renderer with a short-lived compiled-page cache and strong tenant filtering. */
export async function renderHelpCenter({
  auth,
  dbClients,
  request,
  workspaceKey,
  byDomain = false
}: {
  auth: SubizaAuth
  dbClients: DbClients
  request: Request
  workspaceKey: string
  byDomain?: boolean
}): Promise<HelpRenderResult> {
  const workspace = await resolveWorkspace(dbClients, workspaceKey, byDomain)
  if (!workspace) return { status: 404, body: '<h1>Help center not found</h1>' }

  const includePrivate = await canReadPrivate({
    auth,
    dbClients,
    request,
    workspaceId: workspace.id
  })
  const url = new URL(request.url)
  const parts = url.pathname.split('/').filter(Boolean)
  const relevant = byDomain ? parts : parts.slice(2)
  const homeHref = byDomain ? '/' : `/help/${workspace.slug}`
  const cacheControl = includePrivate
    ? 'private, no-store'
    : 'public, max-age=5, stale-while-revalidate=30'
  const vary = includePrivate ? 'Cookie' : undefined
  const cacheKey = `${workspace.id}:${byDomain ? 'domain' : 'slug'}:${relevant.join('/')}:${includePrivate}`
  const cached = !includePrivate ? getCachedPage(cacheKey) : null
  if (cached) {
    if (request.headers.get('if-none-match') === cached.etag) {
      return { status: 304, body: '', etag: cached.etag, cacheControl }
    }
    return { status: 200, body: cached.body, etag: cached.etag, cacheControl }
  }

  const { collections, articles } = await loadHelpData(dbClients, workspace.id, includePrivate)
  const etag = computeHelpEtag({
    workspaceUpdatedAt: workspace.updatedAt,
    collections,
    articles,
    cacheKey
  })
  if (request.headers.get('if-none-match') === etag) {
    return { status: 304, body: '', etag, cacheControl, ...(vary ? { vary } : {}) }
  }
  const first = relevant[0]

  if (first === 'robots.txt') {
    const body = `User-agent: *
Allow: /
Sitemap: ${url.protocol}//${url.host}${byDomain ? '' : `/help/${workspace.slug}`}/sitemap.xml
`
    return {
      status: 200,
      body,
      contentType: 'text/plain; charset=utf-8',
      cacheControl,
      ...(vary ? { vary } : {})
    }
  }

  if (first === 'llms.txt') {
    const body = `# ${workspace.name} Help Center\n\n${articles.map((article) => `- [${article.title}](./articles/${article.slug}.md)`).join('\n')}\n`
    return {
      status: 200,
      body,
      contentType: 'text/plain; charset=utf-8',
      etag,
      cacheControl,
      ...(vary ? { vary } : {})
    }
  }

  if (first === 'sitemap.xml') {
    const origin = `${url.protocol}//${url.host}`
    const base = byDomain ? origin : `${origin}/help/${workspace.slug}`
    const body = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${articles.map((article) => `<url><loc>${escapeHtml(`${base}/articles/${article.slug}`)}</loc><lastmod>${article.updatedAt.toISOString()}</lastmod></url>`).join('')}</urlset>`
    return {
      status: 200,
      body,
      contentType: 'application/xml; charset=utf-8',
      etag,
      cacheControl,
      ...(vary ? { vary } : {})
    }
  }

  if (first === 'articles' && relevant[1]) {
    const slug = relevant[1].replace(/\.md$/, '')
    const article = articles.find((item) => item.slug === slug)
    if (!article) return { status: 404, body: '<h1>Article not found</h1>', cacheControl }
    const collection = collections.find((item) => item.id === article.collectionId)
    if (!collection)
      return {
        status: 401,
        body: '<h1>Sign in required</h1>',
        cacheControl: 'private, no-store',
        vary: 'Cookie'
      }
    if (relevant[1].endsWith('.md'))
      return {
        status: 200,
        body: article.contentMarkdown,
        contentType: 'text/markdown; charset=utf-8',
        etag,
        cacheControl,
        ...(vary ? { vary } : {})
      }

    const html =
      article.compiledHtmlCache ?? (await renderMarkdownToSafeHtml(article.contentMarkdown))
    const body = `<!doctype html>${renderToString(
      shell({
        title: `${article.title} | ${workspace.name}`,
        description: collection.description ?? '',
        lang: article.locale || collection.locale || 'en',
        ogUrl: url.toString(),
        homeHref,
        children: React.createElement(
          'article',
          { className: 'article' },
          React.createElement('p', { className: 'muted' }, collection.title),
          React.createElement('h1', null, article.title),
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Article HTML is produced by the strict rehype sanitizer before SSR.
          React.createElement('div', { dangerouslySetInnerHTML: { __html: html } })
        )
      })
    )}`
    if (!includePrivate) {
      setCachedPage(cacheKey, { body, etag, expiresAt: Date.now() + CACHE_TTL_MS })
    }
    return { status: 200, body, etag, cacheControl, ...(vary ? { vary } : {}) }
  }

  const grouped = collections.map((collection) => ({
    collection,
    articles: articles.filter((article) => article.collectionId === collection.id).slice(0, 20)
  }))
  if (grouped.length === 0) {
    return {
      status: includePrivate ? 404 : 401,
      body: '<h1>Sign in required</h1>',
      cacheControl: 'private, no-store',
      vary: 'Cookie'
    }
  }

  const indexLang = collections[0]?.locale || 'en'
  const body = `<!doctype html>${renderToString(
    shell({
      title: `${workspace.name} Help Center`,
      description: `Help articles and documentation for ${workspace.name}`,
      lang: indexLang,
      ogUrl: url.toString(),
      homeHref,
      children: React.createElement(
        React.Fragment,
        null,
        React.createElement('h1', null, 'How can we help?'),
        React.createElement(
          'div',
          { className: 'grid' },
          grouped.map(({ collection, articles: items }) =>
            React.createElement(
              'section',
              { className: 'card', key: collection.id },
              React.createElement('h2', null, collection.title),
              collection.description
                ? React.createElement('p', { className: 'muted' }, collection.description)
                : null,
              React.createElement(
                'ul',
                null,
                items.map((article) =>
                  React.createElement(
                    'li',
                    { key: article.id },
                    React.createElement(
                      'a',
                      {
                        href: `${byDomain ? '' : `/help/${workspace.slug}`}/articles/${article.slug}`
                      },
                      article.title
                    )
                  )
                )
              )
            )
          )
        )
      )
    })
  )}`
  if (!includePrivate) {
    setCachedPage(cacheKey, { body, etag, expiresAt: Date.now() + CACHE_TTL_MS })
  }
  return { status: 200, body, etag, cacheControl, ...(vary ? { vary } : {}) }
}

export function registerHelpCenterInvalidationPublisher(
  publisher: ((workspaceId: string) => void) | null
): void {
  invalidationPublisher = publisher
}

export function invalidateHelpCenterCache(
  workspaceId: string,
  options?: { broadcast?: boolean }
): void {
  for (const key of pageCache.keys()) if (key.startsWith(`${workspaceId}:`)) pageCache.delete(key)
  if (options?.broadcast !== false) invalidationPublisher?.(workspaceId)
}

export async function hasHelpCenterCustomDomain({
  dbClients,
  domain
}: {
  dbClients: DbClients
  domain: string
}): Promise<boolean> {
  if (
    !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      domain
    )
  ) {
    return false
  }
  const [workspace] = await dbClients.adminDb
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.customDomain, domain))
    .limit(1)
  return Boolean(workspace)
}
