import { el } from './lib/dom'

export interface HelpSearchResult {
  articleId: string
  title: string
  slug: string
  excerpt: string
  locale: string
  url: string
}

/** Lazy Help Center search UI; it is loaded only when the visitor opens the self-service tab. */
export function createHelpSearch({
  apiUrl,
  workspace,
  locale,
  articleBaseUrl
}: {
  apiUrl: string
  workspace: string
  locale: string
  articleBaseUrl: string
}): HTMLElement {
  const input = el('input', {
    attrs: { type: 'search', placeholder: 'Search help articles…' }
  }) as HTMLInputElement
  const list = el('div', { class: 'sbz-help-results' })
  let timer = 0
  const render = (results: HelpSearchResult[]) => {
    list.replaceChildren(
      ...results.map((result) =>
        el(
          'a',
          {
            class: 'sbz-help-result',
            attrs: {
              href: `${articleBaseUrl}${result.url}`,
              target: '_blank',
              rel: 'noopener noreferrer'
            }
          },
          el('strong', { text: result.title }),
          el('span', { text: result.excerpt })
        )
      )
    )
  }
  input.addEventListener('input', () => {
    window.clearTimeout(timer)
    const q = input.value.trim()
    if (q.length < 2) {
      list.replaceChildren()
      return
    }
    timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ workspace, q, locale })
      const res = await fetch(`${apiUrl}/api/v1/public/help-center/search?${params}`)
      if (!res.ok) return
      const data = (await res.json()) as { results: HelpSearchResult[] }
      render(data.results)
    }, 250)
  })
  return el('div', { class: 'sbz-help' }, input, list)
}
