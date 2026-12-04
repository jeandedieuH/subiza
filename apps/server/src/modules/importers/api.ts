import { safeOutboundFetch } from '@subiza/auth'
import type { MigrationApiConfig, MigrationProvider } from '@subiza/shared'

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

async function fetchJson({
  url,
  headers,
  allowlist,
  maxBytes = 10 * 1024 * 1024
}: {
  url: string
  headers: Record<string, string>
  allowlist?: string | undefined
  maxBytes?: number
}): Promise<unknown> {
  const { response, bytes } = await safeOutboundFetch(url, {
    headers: { accept: 'application/json', ...headers },
    allowlist,
    maxBytes,
    timeoutMs: 30_000
  })
  if (!response.ok) throw new Error(`Migration API request failed (${response.status})`)
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown
}

function paginateItems(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  const obj = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  for (const key of ['data', 'items', 'contacts', 'conversations', 'articles']) {
    const candidate = obj[key]
    if (Array.isArray(candidate)) return candidate
    if (candidate && typeof candidate === 'object') {
      const nested = candidate as Record<string, unknown>
      if (Array.isArray(nested.data)) return nested.data
    }
  }
  return []
}

function nextPageUrl(value: unknown): string | null {
  const obj = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const pages =
    obj.pages && typeof obj.pages === 'object' ? (obj.pages as Record<string, unknown>) : {}
  return typeof pages.next === 'string' ? pages.next : null
}

/** Fetches provider exports over their public APIs using the SSRF-safe outbound fetcher. */
export async function fetchMigrationApiPayload({
  provider,
  config,
  allowlist
}: {
  provider: MigrationProvider
  config: MigrationApiConfig
  allowlist?: string | undefined
}): Promise<unknown> {
  if (provider === 'intercom') {
    const baseUrl = config.baseUrl ?? 'https://api.intercom.io'
    const headers = { authorization: `Bearer ${config.accessToken}`, 'intercom-version': '2.14' }
    async function paged(path: string) {
      const items: unknown[] = []
      let url: string | null = joinUrl(baseUrl, path)
      for (let page = 0; url && page < config.maxPages; page += 1) {
        const body = await fetchJson({ url, headers, allowlist })
        items.push(...paginateItems(body))
        url = nextPageUrl(body)
      }
      return items
    }
    const conversations = await paged('/conversations?per_page=50')
    const detailedConversations = []
    for (const conversation of conversations.slice(0, 1000)) {
      const id = (conversation as { id?: string }).id
      if (!id) continue
      detailedConversations.push(
        await fetchJson({ url: joinUrl(baseUrl, `/conversations/${id}`), headers, allowlist })
      )
    }
    return {
      contacts: await paged('/contacts?per_page=150'),
      conversations: detailedConversations,
      articles: await paged('/articles?per_page=50')
    }
  }

  const baseUrl = config.baseUrl ?? 'https://app.chatwoot.com'
  const accountId = encodeURIComponent(config.accountId ?? '')
  const headers = { api_access_token: config.accessToken }
  async function paged(path: string) {
    const items: unknown[] = []
    for (let page = 1; page <= config.maxPages; page += 1) {
      const separator = path.includes('?') ? '&' : '?'
      const body = await fetchJson({
        url: joinUrl(baseUrl, `${path}${separator}page=${page}`),
        headers,
        allowlist
      })
      const pageItems = paginateItems(body)
      items.push(...pageItems)
      if (pageItems.length < 25) break
    }
    return items
  }

  const accountPath = `/api/v1/accounts/${accountId}`
  const conversations = await paged(`${accountPath}/conversations?status=all`)
  const detailedConversations = []
  for (const conversation of conversations.slice(0, 1000)) {
    const id = (conversation as { id?: string | number }).id
    if (!id) continue
    detailedConversations.push(
      await fetchJson({
        url: joinUrl(baseUrl, `${accountPath}/conversations/${id}`),
        headers,
        allowlist
      })
    )
  }
  return {
    contacts: await paged(`${accountPath}/contacts`),
    conversations: detailedConversations,
    articles: await paged(`${accountPath}/portals/articles`)
  }
}
