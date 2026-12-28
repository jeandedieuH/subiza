import type { SubizaAuth } from '@subiza/auth'
import {
  and,
  asc,
  type DbClients,
  desc,
  eq,
  isNull,
  kbArticleFeedback,
  kbArticles,
  kbCollections,
  kbPortals,
  or,
  sql,
  workspaces
} from '@subiza/db'
import type { AppEnv } from '@subiza/env/server'
import { renderMarkdownToSafeHtml } from '@subiza/kb'
import {
  isValidUuid,
  safeParsePublicId,
  type WidgetHelpArticleDto,
  type WidgetHelpArticleListResponse
} from '@subiza/shared'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { workspaceHasFeature } from '../../libs/entitlements'
import { requireWorkspaceAccess } from '../workspaces/service'
import { chooseLocalizedRows, sortCollectionsByLocale } from './locale'
import { renderPortalLoginPage, verifyPortalSessionCookie } from './portal-auth'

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
  homeHref = '.',
  noindex = false,
  logoUrl,
  faviconUrl,
  brandColor,
  hidePoweredBy = false,
  searchQuery
}: {
  title: string
  description?: string
  lang?: string
  ogUrl?: string
  homeHref?: string
  children: React.ReactNode
  noindex?: boolean
  logoUrl?: string | null
  faviconUrl?: string | null
  brandColor?: string | null
  hidePoweredBy?: boolean
  searchQuery?: string
}) {
  const baseLang = (lang || 'en').split('-')[0]?.toLowerCase() ?? 'en'
  const dir = RTL_LOCALES.has(baseLang) ? 'rtl' : 'ltr'
  const accent = brandColor && /^#[0-9a-f]{3,8}$/i.test(brandColor) ? brandColor : '#155eef'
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
      faviconUrl ? React.createElement('link', { rel: 'icon', href: faviconUrl }) : null,
      description
        ? React.createElement('meta', { name: 'description', content: description })
        : null,
      React.createElement('meta', { property: 'og:title', content: title }),
      description
        ? React.createElement('meta', { property: 'og:description', content: description })
        : null,
      noindex ? React.createElement('meta', { name: 'robots', content: 'noindex,nofollow' }) : null,
      React.createElement('meta', { property: 'og:type', content: 'website' }),
      ogUrl ? React.createElement('meta', { property: 'og:url', content: ogUrl }) : null,
      React.createElement(
        'style',
        null,
        `body{font-family:Inter,system-ui,sans-serif;margin:0;color:#17202a;background:#fff;min-height:100vh;display:flex;flex-direction:column}main{max-width:920px;width:100%;margin:0 auto;padding:48px 24px;flex:1;box-sizing:border-box}a{color:${accent};text-decoration:none}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.card{border:1px solid #e5e7eb;border-radius:12px;padding:18px}.muted{color:#667085}.article{line-height:1.7}.article pre{overflow:auto;padding:16px;border-radius:10px;background:#101828;color:#f9fafb}.article img{max-width:100%}header{border-bottom:1px solid #e5e7eb;padding:16px 24px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}header a{font-weight:700}.search-form{display:flex;gap:8px;max-width:520px;margin:16px 0 28px}.search-form input{flex:1;padding:10px 14px;border:1px solid #d0d5dd;border-radius:10px;font-size:14px}.search-form button{padding:10px 16px;border:0;border-radius:10px;background:${accent};color:#fff;font-weight:600;cursor:pointer}footer{border-top:1px solid #e5e7eb;padding:16px 24px;text-align:center;font-size:12px;color:#667085}`
      )
    ),
    React.createElement(
      'body',
      null,
      React.createElement(
        'header',
        null,
        React.createElement(
          'a',
          { href: homeHref, style: brandColor ? { color: brandColor } : undefined },
          logoUrl
            ? React.createElement('img', {
                src: logoUrl,
                alt: title,
                style: { maxHeight: 28, verticalAlign: 'middle', marginRight: 8 }
              })
            : null,
          title
        ),
        React.createElement(
          'form',
          { method: 'get', action: homeHref, style: { display: 'flex', gap: 6 } },
          React.createElement('input', {
            type: 'search',
            name: 'q',
            defaultValue: searchQuery ?? '',
            placeholder: 'Search articles…',
            'aria-label': 'Search help articles',
            style: {
              padding: '6px 10px',
              border: '1px solid #d0d5dd',
              borderRadius: 8,
              fontSize: 13
            }
          }),
          React.createElement(
            'button',
            {
              type: 'submit',
              style: {
                padding: '6px 12px',
                border: 0,
                borderRadius: 8,
                background: accent,
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer'
              }
            },
            'Search'
          )
        )
      ),
      React.createElement('main', null, children),
      hidePoweredBy
        ? null
        : React.createElement(
            'footer',
            null,
            'Powered by ',
            React.createElement(
              'a',
              { href: 'https://subiza.xyz', target: '_blank', rel: 'noreferrer' },
              'Subiza'
            )
          )
    )
  )
}

export async function resolvePortalContext(
  dbClients: DbClients,
  slugOrDomain: string,
  byDomain: boolean
) {
  if (byDomain) {
    const [portal] = await dbClients.adminDb
      .select()
      .from(kbPortals)
      .where(eq(kbPortals.customDomain, slugOrDomain))
      .limit(1)
    if (portal) {
      const [workspace] = await dbClients.adminDb
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, portal.workspaceId))
        .limit(1)
      return workspace ? { workspace, portal } : null
    }
  } else {
    const [portal] = await dbClients.adminDb
      .select()
      .from(kbPortals)
      .where(eq(kbPortals.slug, slugOrDomain))
      .limit(1)
    if (portal) {
      const [workspace] = await dbClients.adminDb
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, portal.workspaceId))
        .limit(1)
      return workspace ? { workspace, portal } : null
    }
  }

  const [workspace] = await dbClients.adminDb
    .select()
    .from(workspaces)
    .where(
      eq(
        byDomain
          ? workspaces.customDomain
          : isValidUuid(slugOrDomain) || safeParsePublicId('workspace', slugOrDomain)
            ? workspaces.id
            : workspaces.slug,
        (safeParsePublicId('workspace', slugOrDomain) ?? slugOrDomain).toLowerCase()
      )
    )
    .limit(1)
  if (!workspace) return null
  const [portal] = await dbClients.adminDb
    .select()
    .from(kbPortals)
    .where(eq(kbPortals.workspaceId, workspace.id))
    .orderBy(asc(kbPortals.createdAt))
    .limit(1)
  return { workspace, portal: portal ?? null }
}

export async function canReadPrivate({
  auth,
  dbClients,
  request,
  workspaceId,
  portalId,
  env
}: {
  auth: SubizaAuth
  dbClients: DbClients
  request: Request
  workspaceId: string
  portalId?: string | null
  env?: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'> | undefined
}) {
  if (
    env &&
    !(await workspaceHasFeature({
      dbClients,
      workspaceId,
      env,
      feature: 'privatePortals'
    }))
  ) {
    return false
  }
  const portalSession = await verifyPortalSessionCookie({
    dbClients,
    request,
    workspaceId,
    portalId: portalId ?? null
  })
  if (portalSession) return true
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null)
  if (!session) return false
  return Boolean(
    await requireWorkspaceAccess({
      db: dbClients.appDb,
      workspaceId,
      userId: session.user.id,
      requiredRole: 'viewer',
      env
    })
  )
}

async function loadHelpData(
  dbClients: DbClients,
  workspaceId: string,
  includePrivate: boolean,
  portalId?: string | null,
  locale?: string,
  defaultLocale = 'en'
) {
  return dbClients.adminDb.transaction(async (tx) => {
    const collections = await tx
      .select()
      .from(kbCollections)
      .where(eq(kbCollections.workspaceId, workspaceId))
      .orderBy(asc(kbCollections.sortOrder), asc(kbCollections.title))
    const visibleCollections = collections.filter(
      (collection) => includePrivate || collection.visibility === 'public'
    )
    const articles = await tx
      .select()
      .from(kbArticles)
      .where(and(eq(kbArticles.workspaceId, workspaceId), eq(kbArticles.status, 'published')))
      .orderBy(desc(kbArticles.publishedAt))
      .limit(500)
    const portalCollections = visibleCollections.filter((collection) =>
      portalId ? collection.portalId === portalId || collection.portalId == null : true
    )
    const portalCollectionIds = new Set(portalCollections.map((collection) => collection.id))
    const portalArticles = articles.filter(
      (article) =>
        portalCollectionIds.has(article.collectionId) &&
        (!portalId || article.portalId === portalId || article.portalId == null)
    )
    const requested = locale ?? defaultLocale
    const localizedArticles = chooseLocalizedRows({
      rows: portalArticles,
      requestedLocale: requested,
      defaultLocale
    })
    return {
      collections: sortCollectionsByLocale({
        rows: portalCollections,
        requestedLocale: requested,
        defaultLocale
      }),
      articles: localizedArticles.filter((article) => portalCollectionIds.has(article.collectionId))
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
  byDomain = false,
  env
}: {
  auth: SubizaAuth
  dbClients: DbClients
  request: Request
  workspaceKey: string
  byDomain?: boolean
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
}): Promise<HelpRenderResult> {
  const context = await resolvePortalContext(dbClients, workspaceKey, byDomain)
  if (!context) return { status: 404, body: '<h1>Help center not found</h1>' }
  const { workspace, portal } = context
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return { status: 403, body: '<h1>Help Center is not available on this plan</h1>' }
  }
  if (
    byDomain &&
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'customHelpCenterDomain'
    }))
  ) {
    return { status: 403, body: '<h1>Custom Help Center domain is not available on this plan</h1>' }
  }

  const allowWhiteLabel = await workspaceHasFeature({
    dbClients,
    workspaceId: workspace.id,
    env,
    feature: 'whiteLabel'
  })
  const hidePoweredBy = Boolean(workspace.whiteLabelHidePoweredBy && allowWhiteLabel)

  const includePrivate = await canReadPrivate({
    auth,
    dbClients,
    request,
    workspaceId: workspace.id,
    portalId: portal?.id ?? null,
    env
  })
  const url = new URL(request.url)
  const searchQuery = url.searchParams.get('q')?.trim() ?? ''
  const requestedLocale = url.searchParams.get('locale') ?? portal?.defaultLocale ?? undefined
  const parts = url.pathname.split('/').filter(Boolean)
  const relevant = byDomain ? parts : parts.slice(2)
  const portalSlug = portal?.slug ?? workspace.slug
  const basePath = byDomain ? '' : `/help/${portalSlug}`
  const homeHref = byDomain ? '/' : `/help/${portalSlug}`
  const isPortalPrivate = portal?.visibility === 'private'

  if (isPortalPrivate && !includePrivate) {
    return {
      status: 401,
      body: renderPortalLoginPage({
        title: portal?.name ?? `${workspace.name} Help Center`,
        homeHref,
        basePath,
        logoUrl: portal?.logoUrl ?? workspace.logoUrl,
        brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null
      }),
      cacheControl: 'private, no-store',
      vary: 'Cookie'
    }
  }

  const cacheControl =
    includePrivate || isPortalPrivate || searchQuery
      ? 'private, no-store'
      : 'public, max-age=5, stale-while-revalidate=30'
  const vary = includePrivate || isPortalPrivate ? 'Cookie' : undefined
  const cacheKey = `${workspace.id}:${portal?.id ?? 'legacy'}:${byDomain ? 'domain' : 'slug'}:${relevant.join('/')}:${requestedLocale}:${includePrivate}:${hidePoweredBy}`
  const cached =
    !includePrivate && !isPortalPrivate && !searchQuery ? getCachedPage(cacheKey) : null
  if (cached) {
    if (request.headers.get('if-none-match') === cached.etag) {
      return { status: 304, body: '', etag: cached.etag, cacheControl }
    }
    return { status: 200, body: cached.body, etag: cached.etag, cacheControl }
  }

  const { collections, articles } = await loadHelpData(
    dbClients,
    workspace.id,
    includePrivate,
    portal?.id,
    requestedLocale,
    portal?.defaultLocale ?? 'en'
  )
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
Sitemap: ${url.protocol}//${url.host}${basePath}/sitemap.xml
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
    const body = `# ${portal?.name ?? `${workspace.name} Help Center`}\n\n${articles.map((article) => `- [${article.title}](./articles/${article.slug}.md)`).join('\n')}\n`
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
    const base = `${origin}${basePath}`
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
        body: renderPortalLoginPage({
          title: portal?.name ?? `${workspace.name} Help Center`,
          homeHref,
          basePath,
          logoUrl: portal?.logoUrl ?? workspace.logoUrl,
          brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null
        }),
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

    void dbClients.adminDb
      .update(kbArticles)
      .set({ viewCount: article.viewCount + 1 })
      .where(eq(kbArticles.id, article.id))
      .catch(() => undefined)
    const html =
      article.compiledHtmlCache ?? (await renderMarkdownToSafeHtml(article.contentMarkdown))
    const body = `<!doctype html>${renderToString(
      shell({
        title: `${article.title} | ${workspace.name}`,
        description: collection.description ?? '',
        lang: article.locale || collection.locale || portal?.defaultLocale || 'en',
        noindex: Boolean(portal?.noindex || article.noindex),
        logoUrl: portal?.logoUrl ?? workspace.logoUrl,
        faviconUrl: portal?.faviconUrl ?? null,
        brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null,
        hidePoweredBy,
        ogUrl: url.toString(),
        homeHref,
        searchQuery,
        children: React.createElement(
          'article',
          { className: 'article' },
          React.createElement('p', { className: 'muted' }, collection.title),
          React.createElement('h1', null, article.title),
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Article HTML is produced by the strict rehype sanitizer before SSR.
          React.createElement('div', { dangerouslySetInnerHTML: { __html: html } }),
          React.createElement(
            'form',
            {
              method: 'post',
              action: `${basePath}/articles/${article.slug}/feedback`,
              className: 'card'
            },
            React.createElement('strong', null, 'Was this article helpful?'),
            ' ',
            React.createElement(
              'button',
              { type: 'submit', name: 'helpful', value: 'true' },
              'Yes'
            ),
            ' ',
            React.createElement('button', { type: 'submit', name: 'helpful', value: 'false' }, 'No')
          )
        )
      })
    )}`
    if (!includePrivate) {
      setCachedPage(cacheKey, { body, etag, expiresAt: Date.now() + CACHE_TTL_MS })
    }
    return { status: 200, body, etag, cacheControl, ...(vary ? { vary } : {}) }
  }

  if (searchQuery) {
    const qLower = searchQuery.toLowerCase()
    const matches = articles.filter(
      (item) =>
        item.title.toLowerCase().includes(qLower) ||
        item.contentMarkdown.toLowerCase().includes(qLower)
    )
    const body = `<!doctype html>${renderToString(
      shell({
        title: `Search: ${searchQuery} | ${portal?.name ?? workspace.name}`,
        description: `Search results for ${searchQuery}`,
        lang: requestedLocale ?? portal?.defaultLocale ?? 'en',
        noindex: true,
        logoUrl: portal?.logoUrl ?? workspace.logoUrl,
        faviconUrl: portal?.faviconUrl ?? null,
        brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null,
        hidePoweredBy,
        ogUrl: url.toString(),
        homeHref,
        searchQuery,
        children: React.createElement(
          React.Fragment,
          null,
          React.createElement('h1', null, `Search results for "${searchQuery}"`),
          React.createElement(
            'p',
            { className: 'muted' },
            `${matches.length} ${matches.length === 1 ? 'article' : 'articles'} found`
          ),
          matches.length === 0
            ? React.createElement(
                'p',
                { className: 'card muted' },
                'No matching articles found. Try a different keyword.'
              )
            : React.createElement(
                'div',
                { className: 'grid' },
                matches.map((item) =>
                  React.createElement(
                    'a',
                    {
                      key: item.id,
                      href: `${basePath}/articles/${item.slug}`,
                      className: 'card'
                    },
                    React.createElement('strong', null, item.title),
                    React.createElement(
                      'p',
                      { className: 'muted', style: { fontSize: 13, marginBottom: 0 } },
                      stripMarkdownExcerpt(item.contentMarkdown)
                    )
                  )
                )
              )
        )
      })
    )}`
    return { status: 200, body, cacheControl: 'private, no-store', ...(vary ? { vary } : {}) }
  }

  const grouped = collections.map((collection) => ({
    collection,
    articles: articles.filter((article) => article.collectionId === collection.id).slice(0, 20)
  }))

  // Check if there are private collections hidden from an unauthenticated visitor before returning 401.
  if (grouped.length === 0 && !includePrivate) {
    const [anyPrivate] = await dbClients.adminDb
      .select({ id: kbCollections.id })
      .from(kbCollections)
      .where(
        and(eq(kbCollections.workspaceId, workspace.id), eq(kbCollections.visibility, 'private'))
      )
      .limit(1)
    if (anyPrivate) {
      return {
        status: 401,
        body: renderPortalLoginPage({
          title: portal?.name ?? `${workspace.name} Help Center`,
          homeHref,
          basePath,
          logoUrl: portal?.logoUrl ?? workspace.logoUrl,
          brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null
        }),
        cacheControl: 'private, no-store',
        vary: 'Cookie'
      }
    }
  }

  const indexLang = collections[0]?.locale || portal?.defaultLocale || 'en'
  const body = `<!doctype html>${renderToString(
    shell({
      title: portal?.name ?? `${workspace.name} Help Center`,
      description: `Help articles and documentation for ${portal?.name ?? workspace.name}`,
      lang: requestedLocale ?? indexLang,
      noindex: Boolean(portal?.noindex),
      logoUrl: portal?.logoUrl ?? workspace.logoUrl,
      faviconUrl: portal?.faviconUrl ?? null,
      brandColor: portal?.brandColor ?? workspace.settingsJson?.brandColor ?? null,
      hidePoweredBy,
      ogUrl: url.toString(),
      homeHref,
      searchQuery,
      children: React.createElement(
        React.Fragment,
        null,
        React.createElement('h1', null, 'How can we help?'),
        grouped.length === 0
          ? React.createElement(
              'p',
              { className: 'card muted' },
              'No articles published yet. Check back soon!'
            )
          : React.createElement(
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
                            href: `${basePath}/articles/${article.slug}`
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

export async function submitPublicArticleFeedback({
  dbClients,
  env,
  auth,
  request,
  workspaceSlug,
  byDomain = false,
  articleSlug,
  helpful,
  comment,
  visitorHash
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  auth?: SubizaAuth | undefined
  request?: Request | undefined
  workspaceSlug: string
  byDomain?: boolean | undefined
  articleSlug: string
  helpful: boolean
  comment?: string | undefined
  visitorHash?: string | undefined
}): Promise<boolean> {
  const context = await resolvePortalContext(dbClients, workspaceSlug, byDomain)
  if (!context) return false
  const { workspace, portal } = context
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return false
  }
  const [row] = await dbClients.adminDb
    .select({
      article: kbArticles,
      collectionVisibility: kbCollections.visibility
    })
    .from(kbArticles)
    .innerJoin(kbCollections, eq(kbArticles.collectionId, kbCollections.id))
    .where(
      and(
        eq(kbArticles.workspaceId, workspace.id),
        eq(kbArticles.slug, articleSlug),
        eq(kbArticles.status, 'published')
      )
    )
    .limit(1)
  if (!row) return false
  const { article, collectionVisibility } = row
  if (portal && article.portalId !== portal.id && article.portalId != null) return false

  // Prevent unauthenticated slug enumeration or vote injection on private portals/collections.
  const requiresPrivateAccess =
    portal?.visibility === 'private' || collectionVisibility === 'private'
  if (requiresPrivateAccess) {
    if (!auth || !request) return false
    const allowed = await canReadPrivate({
      auth,
      dbClients,
      request,
      workspaceId: workspace.id,
      portalId: portal?.id ?? null,
      env
    })
    if (!allowed) return false
  }
  await dbClients.adminDb.transaction(async (tx) => {
    await tx.insert(kbArticleFeedback).values({
      workspaceId: workspace.id,
      articleId: article.id,
      helpful,
      comment: comment?.slice(0, 1000) || null,
      visitorHash: visitorHash?.slice(0, 128) || null
    })
    await tx
      .update(kbArticles)
      .set(
        helpful
          ? { helpfulCount: sql`${kbArticles.helpfulCount} + 1` }
          : { unhelpfulCount: sql`${kbArticles.unhelpfulCount} + 1` }
      )
      .where(eq(kbArticles.id, article.id))
  })
  return true
}

function stripMarkdownExcerpt(markdown: string): string {
  return markdown.replace(/[#*`|[\]()]/g, '').slice(0, 180)
}

export async function hasPublicHelpArticles({
  dbClients,
  env,
  workspaceId
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceId: string
}): Promise<boolean> {
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return false
  }
  const [portal] = await dbClients.adminDb
    .select({ id: kbPortals.id, visibility: kbPortals.visibility })
    .from(kbPortals)
    .where(eq(kbPortals.workspaceId, workspaceId))
    .orderBy(asc(kbPortals.createdAt))
    .limit(1)
  if (portal?.visibility === 'private') return false

  const [row] = await dbClients.adminDb
    .select({ id: kbArticles.id })
    .from(kbArticles)
    .innerJoin(kbCollections, eq(kbArticles.collectionId, kbCollections.id))
    .where(
      and(
        eq(kbArticles.workspaceId, workspaceId),
        eq(kbArticles.status, 'published'),
        eq(kbCollections.workspaceId, workspaceId),
        eq(kbCollections.visibility, 'public'),
        ...(portal
          ? [
              or(eq(kbCollections.portalId, portal.id), isNull(kbCollections.portalId)),
              or(eq(kbArticles.portalId, portal.id), isNull(kbArticles.portalId))
            ]
          : [])
      )
    )
    .limit(1)
  return Boolean(row)
}

export async function listPublicHelpArticles({
  dbClients,
  env,
  workspaceKey,
  locale,
  limit = 5
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceKey: string
  locale?: string | undefined
  limit?: number | undefined
}): Promise<WidgetHelpArticleListResponse> {
  const context = await resolvePortalContext(dbClients, workspaceKey, false)
  if (!context) return { enabled: false, articles: [] }
  const { workspace, portal } = context
  if (portal?.visibility === 'private') return { enabled: false, articles: [] }
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return { enabled: false, articles: [] }
  }
  const { articles } = await loadHelpData(
    dbClients,
    workspace.id,
    false,
    portal?.id,
    locale,
    portal?.defaultLocale ?? 'en'
  )
  const clampedLimit = Math.min(Math.max(limit, 1), 20)
  const sorted = [...articles].sort((a, b) => {
    if (b.viewCount !== a.viewCount) return b.viewCount - a.viewCount
    if (b.helpfulCount !== a.helpfulCount) return b.helpfulCount - a.helpfulCount
    return (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)
  })
  return {
    enabled: true,
    articles: sorted.slice(0, clampedLimit).map((row) => ({
      articleId: row.id,
      title: row.title,
      slug: row.slug,
      excerpt: stripMarkdownExcerpt(row.contentMarkdown.slice(0, 260)),
      locale: row.locale,
      url: `/help/${portal?.slug ?? workspace.slug}/articles/${row.slug}`
    }))
  }
}

export async function getPublicHelpArticle({
  dbClients,
  env,
  workspaceKey,
  slug,
  locale
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceKey: string
  slug: string
  locale?: string | undefined
}): Promise<WidgetHelpArticleDto | null> {
  const context = await resolvePortalContext(dbClients, workspaceKey, false)
  if (!context) return null
  const { workspace, portal } = context
  if (portal?.visibility === 'private') return null
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return null
  }
  const { collections, articles } = await loadHelpData(
    dbClients,
    workspace.id,
    false,
    portal?.id,
    locale,
    portal?.defaultLocale ?? 'en'
  )
  const article = articles.find((item) => item.slug === slug)
  if (!article) return null
  const collection = collections.find((item) => item.id === article.collectionId)
  if (!collection) return null

  void dbClients.adminDb
    .update(kbArticles)
    .set({ viewCount: sql`${kbArticles.viewCount} + 1` })
    .where(eq(kbArticles.id, article.id))
    .catch(() => undefined)

  return {
    articleId: article.id,
    title: article.title,
    slug: article.slug,
    excerpt: stripMarkdownExcerpt(article.contentMarkdown.slice(0, 260)),
    locale: article.locale,
    url: `/help/${portal?.slug ?? workspace.slug}/articles/${article.slug}`,
    contentMarkdown: article.contentMarkdown,
    collectionTitle: collection.title ?? null,
    updatedAt: article.updatedAt.toISOString()
  }
}

export async function searchPublicHelpCenter({
  dbClients,
  env,
  workspaceKey,
  query,
  locale
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  workspaceKey: string
  query: string
  locale?: string | undefined
}) {
  const context = await resolvePortalContext(dbClients, workspaceKey, false)
  if (!context) return []
  const { workspace, portal } = context
  if (portal?.visibility === 'private') return []
  if (
    !(await workspaceHasFeature({
      dbClients,
      workspaceId: workspace.id,
      env,
      feature: 'helpCenter'
    }))
  ) {
    return []
  }
  const q = `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
  const rows = await dbClients.adminDb
    .select({
      id: kbArticles.id,
      title: kbArticles.title,
      slug: kbArticles.slug,
      locale: kbArticles.locale,
      excerpt: sql<string>`left(${kbArticles.contentMarkdown}, 260)`,
      collectionId: kbArticles.collectionId,
      portalId: kbArticles.portalId,
      collectionPortalId: kbCollections.portalId,
      translationGroupId: kbArticles.translationGroupId
    })
    .from(kbArticles)
    .innerJoin(kbCollections, eq(kbArticles.collectionId, kbCollections.id))
    .where(
      and(
        eq(kbArticles.workspaceId, workspace.id),
        eq(kbArticles.status, 'published'),
        eq(kbCollections.visibility, 'public'),
        sql`(${kbArticles.title} ILIKE ${q} ESCAPE '\' OR ${kbArticles.contentMarkdown} ILIKE ${q} ESCAPE '\')`
      )
    )
    .limit(50)
  const portalRows = rows.filter(
    (row) =>
      !portal ||
      ((row.portalId === portal.id || row.portalId == null) &&
        (row.collectionPortalId === portal.id || row.collectionPortalId == null))
  )
  return chooseLocalizedRows({
    rows: portalRows,
    requestedLocale: locale ?? portal?.defaultLocale ?? 'en',
    defaultLocale: portal?.defaultLocale ?? 'en'
  })
    .slice(0, 10)
    .map((row) => ({
      articleId: row.id,
      title: row.title,
      slug: row.slug,
      excerpt: stripMarkdownExcerpt(row.excerpt),
      locale: row.locale,
      url: `/help/${portal?.slug ?? workspace.slug}/articles/${row.slug}`
    }))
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
  env,
  domain
}: {
  dbClients: DbClients
  env: Pick<AppEnv, 'SUBIZA_DEPLOYMENT_MODE' | 'ADMIN_ALLOWLIST_EMAILS'>
  domain: string
}): Promise<boolean> {
  if (
    !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      domain
    )
  ) {
    return false
  }
  const [portal] = await dbClients.adminDb
    .select({ id: kbPortals.id, workspaceId: kbPortals.workspaceId })
    .from(kbPortals)
    .where(eq(kbPortals.customDomain, domain))
    .limit(1)
  if (portal) {
    return workspaceHasFeature({
      dbClients,
      workspaceId: portal.workspaceId,
      env,
      feature: 'customHelpCenterDomain'
    })
  }
  const [workspace] = await dbClients.adminDb
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.customDomain, domain))
    .limit(1)
  if (!workspace) return false
  return workspaceHasFeature({
    dbClients,
    workspaceId: workspace.id,
    env,
    feature: 'customHelpCenterDomain'
  })
}
