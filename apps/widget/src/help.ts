import { el, iconSvg } from './lib/dom'
import { loadWidgetChunk } from './lib/helpers'
import { appendSheet } from './lib/sheet'
import type { WidgetStrings } from './types'

export interface HelpSearchResult {
  articleId: string
  title: string
  slug: string
  excerpt: string
  locale: string
  url: string
}

export interface HelpArticleDetail extends HelpSearchResult {
  contentMarkdown: string
  collectionTitle: string | null
  updatedAt: string
}

const SEARCH_ICON = ['M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', 'm21 21-4.35-4.35']
const CLEAR_ICON = ['M18 6 6 18', 'm6 6 12 12']
const BACK_ICON = ['M19 12H5', 'm12 19-7-7 7-7']
const EXT_ICON = [
  'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  'M15 3h6v6',
  'M10 14 21 3'
]

/** Help styles live in the lazy chunk so the core chat bundle stays within its size budget. */
export const HELP_CSS = `
.sbz-visually-hidden{position:absolute;clip-path:inset(50%);overflow:hidden;width:1px;height:1px;margin:-1px;padding:0;border:0;white-space:nowrap}
.sbz-help{display:grid;gap:7px}
.sbz-help-search{position:relative;display:flex;align-items:center}
.sbz-help-search>svg{position:absolute;inset-inline-start:12px;color:var(--sbz-text-muted);pointer-events:none}
.sbz-help-input{appearance:none;width:100%;min-height:40px;border:1px solid color-mix(in srgb,var(--sbz-text-muted) 50%,var(--sbz-input-border));border-radius:var(--sbz-radius-pill);background:var(--sbz-canvas);color:var(--sbz-text);font:inherit;font-size:14px;padding:8px 36px;transition:border-color var(--sbz-duration-base) var(--sbz-ease-out)}
.sbz-help-input::placeholder{color:var(--sbz-text-muted);opacity:1}
.sbz-help-input:hover{border-color:var(--sbz-text-muted)}
.sbz-help-input:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:2px;border-color:var(--sbz-brand-text)}
.sbz-help-input::-webkit-search-cancel-button{appearance:none;display:none}
.sbz-help-input::-ms-clear{display:none}
.sbz-help-clear{position:absolute;inset-inline-end:6px;width:28px;height:28px;border:0;border-radius:var(--sbz-radius-pill);background:transparent;color:var(--sbz-text-muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.sbz-help-clear[hidden]{display:none}
.sbz-help-clear:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-help-clear:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:1px}
.sbz-help-label{margin:2px 2px 0;font-size:11px;font-weight:600;letter-spacing:.02em;text-transform:uppercase;color:var(--sbz-text-muted)}
.sbz-help-results{display:grid;gap:6px}
.sbz-help-result{appearance:none;width:100%;text-align:start;font:inherit;cursor:pointer;display:grid;gap:4px;border:1px solid var(--sbz-border);background:var(--sbz-canvas);border-radius:var(--sbz-radius-md);padding:9px 11px;text-decoration:none;color:var(--sbz-text);transition:border-color .15s,background-color .15s}
.sbz-help-result:hover{border-color:var(--sbz-brand-text);background:var(--sbz-surface)}
.sbz-help-result strong{font-size:13px;font-weight:600}
.sbz-help-result span{margin:0;font-size:12px;color:var(--sbz-text-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sbz-help-state{display:grid;gap:8px;justify-items:start;border:1px dashed var(--sbz-border);background:var(--sbz-canvas);border-radius:var(--sbz-radius-md);padding:10px 12px;font-size:12.5px;color:var(--sbz-text-muted)}
.sbz-help-action{border:1px solid var(--sbz-border);background:var(--sbz-surface);color:var(--sbz-text);border-radius:var(--sbz-radius-md);font:inherit;font-size:12px;font-weight:500;padding:5px 10px;cursor:pointer}
.sbz-help-action:hover{border-color:var(--sbz-brand-text);color:var(--sbz-brand-text)}
.sbz-help-reader{display:grid;gap:10px;border:1px solid var(--sbz-border);background:var(--sbz-canvas);border-radius:var(--sbz-radius-xl);padding:12px}
.sbz-help-reader-bar{display:flex;align-items:center;justify-content:space-between;gap:8px}
.sbz-help-back,.sbz-help-ext{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12px;font-weight:500;color:var(--sbz-text-muted);background:transparent;border:0;padding:4px 6px;border-radius:var(--sbz-radius-md);cursor:pointer;text-decoration:none}
.sbz-help-back:hover,.sbz-help-ext:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-help-coll{margin:0;font-size:11px;font-weight:600;color:var(--sbz-brand-text)}
.sbz-help-title{margin:0;font-size:15px;font-weight:700;color:var(--sbz-text);line-height:1.3}
.sbz-help-md{font-size:13px;line-height:1.55;color:var(--sbz-text);overflow-wrap:anywhere}
.sbz-help-fb{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--sbz-border);padding-top:9px;font-size:12px;color:var(--sbz-text-muted)}
.sbz-help-fb-btns{display:flex;gap:6px}
@media (pointer:coarse){.sbz-help-input{min-height:48px;font-size:16px}.sbz-help-clear{width:32px;height:32px}}
`

let helpSearchCount = 0

/** Lazy Help Center search, popular articles, and in-widget article reader. */
export function createHelpSearch({
  apiUrl,
  workspace,
  locale,
  articleBaseUrl,
  shadowRoot,
  moduleBaseUrl,
  strings,
  onStartChat,
  onUnavailable
}: {
  apiUrl: string
  workspace: string
  locale: string
  articleBaseUrl: string
  shadowRoot: ShadowRoot
  moduleBaseUrl?: string
  strings?: Partial<WidgetStrings>
  onStartChat?: (prefill?: string) => void
  onUnavailable?: (() => void) | undefined
}): HTMLElement {
  const s = strings ?? {}
  appendSheet(shadowRoot, HELP_CSS, 'help')
  helpSearchCount += 1
  const inputId = `sbz-help-search-${helpSearchCount}`
  const resultsId = `${inputId}-results`
  const input = el('input', {
    class: 'sbz-help-input',
    attrs: {
      id: inputId,
      type: 'search',
      name: 'q',
      placeholder: s.helpSearchPlaceholder ?? 'Search help articles…',
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      enterkeyhint: 'search',
      'aria-controls': resultsId
    }
  }) as HTMLInputElement
  const list = el('div', { class: 'sbz-help-results', attrs: { id: resultsId } })
  const readerHost = el('div', { hidden: true })
  let popularArticles: HelpSearchResult[] = []
  let timer = 0
  // Abort stale lookups so a slower earlier request cannot overwrite newer query results.
  let controller: AbortController | null = null

  const cancelPendingSearch = () => {
    window.clearTimeout(timer)
    controller?.abort()
    controller = null
  }

  const clearButton = el(
    'button',
    {
      type: 'button',
      class: 'sbz-help-clear',
      hidden: true,
      ariaLabel: s.helpClearSearch ?? 'Clear search',
      on: {
        click: () => {
          input.value = ''
          cancelPendingSearch()
          clearButton.hidden = true
          renderPopular()
          input.focus()
        }
      }
    },
    iconSvg(CLEAR_ICON, 13)
  )

  const searchBar = el(
    'div',
    { class: 'sbz-help-search' },
    iconSvg(SEARCH_ICON, 15),
    input,
    clearButton
  )

  const root = el(
    'search',
    { class: 'sbz-help' },
    el('label', {
      class: 'sbz-visually-hidden',
      text: s.helpSearchLabel ?? 'Search help articles',
      attrs: { for: inputId }
    }),
    searchBar,
    list,
    readerHost
  )

  const showBrowseMode = () => {
    readerHost.hidden = true
    readerHost.replaceChildren()
    searchBar.hidden = false
    list.hidden = false
  }

  const openArticle = async (summary: HelpSearchResult) => {
    searchBar.hidden = true
    list.hidden = true
    readerHost.hidden = false
    readerHost.replaceChildren(
      el(
        'div',
        { class: 'sbz-help-reader' },
        el(
          'div',
          { class: 'sbz-help-reader-bar' },
          el(
            'button',
            {
              type: 'button',
              class: 'sbz-help-back',
              on: { click: () => showBrowseMode() }
            },
            iconSvg(BACK_ICON, 14),
            s.helpBack ?? 'Back'
          ),
          el(
            'a',
            {
              class: 'sbz-help-ext',
              attrs: {
                href: `${articleBaseUrl}${summary.url}`,
                target: '_blank',
                rel: 'noopener noreferrer'
              }
            },
            s.helpOpen ?? 'Open',
            iconSvg(EXT_ICON, 12)
          )
        ),
        el('h4', { class: 'sbz-help-title', text: summary.title }),
        el('p', { class: 'sbz-help-label', text: s.helpLoading ?? 'Loading article…' })
      )
    )

    try {
      const params = new URLSearchParams({ workspace, locale })
      const res = await fetch(
        `${apiUrl}/api/v1/public/help-center/articles/${encodeURIComponent(summary.slug)}?${params}`
      )
      if (!res.ok) throw new Error('Unable to load article')
      const { article } = (await res.json()) as { article: HelpArticleDetail }

      const mdHost = el('div', { class: 'sbz-help-md' })
      if (moduleBaseUrl) {
        void loadWidgetChunk<{
          renderMarkdownInto: (c: HTMLElement, sr: ShadowRoot, src: string) => void
        }>(moduleBaseUrl, 'markdown.js').then((mod) => {
          mod.renderMarkdownInto(mdHost, shadowRoot, article.contentMarkdown)
        })
      } else {
        mdHost.textContent = article.contentMarkdown
      }

      const feedbackBox = el('div', { class: 'sbz-help-fb' })
      const sendFeedback = async (helpful: boolean) => {
        feedbackBox.replaceChildren(
          el('span', { text: s.helpThanks ?? 'Thanks for your feedback!' })
        )
        try {
          await fetch(
            `${apiUrl}/api/v1/public/help-center/articles/${encodeURIComponent(article.slug)}/feedback`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ workspace, helpful })
            }
          )
        } catch {
          // Feedback persistence is best-effort.
        }
      }

      feedbackBox.append(
        el('span', { text: s.helpWasHelpful ?? 'Was this helpful?' }),
        el(
          'div',
          { class: 'sbz-help-fb-btns' },
          el('button', {
            type: 'button',
            class: 'sbz-help-action',
            text: s.helpYes ?? 'Yes',
            on: { click: () => void sendFeedback(true) }
          }),
          el('button', {
            type: 'button',
            class: 'sbz-help-action',
            text: s.helpNo ?? 'No',
            on: { click: () => void sendFeedback(false) }
          })
        )
      )

      readerHost.replaceChildren(
        el(
          'div',
          { class: 'sbz-help-reader' },
          el(
            'div',
            { class: 'sbz-help-reader-bar' },
            el(
              'button',
              {
                type: 'button',
                class: 'sbz-help-back',
                on: { click: () => showBrowseMode() }
              },
              iconSvg(BACK_ICON, 14),
              s.helpBack ?? 'Back'
            ),
            el(
              'a',
              {
                class: 'sbz-help-ext',
                attrs: {
                  href: `${articleBaseUrl}${article.url}`,
                  target: '_blank',
                  rel: 'noopener noreferrer'
                }
              },
              s.helpOpen ?? 'Open',
              iconSvg(EXT_ICON, 12)
            )
          ),
          article.collectionTitle
            ? el('p', { class: 'sbz-help-coll', text: article.collectionTitle })
            : null,
          el('h4', { class: 'sbz-help-title', text: article.title }),
          mdHost,
          feedbackBox,
          onStartChat
            ? el('button', {
                type: 'button',
                class: 'sbz-help-action',
                text: s.helpStillNeedHelp ?? 'Still need help? Ask us',
                on: {
                  click: () => {
                    showBrowseMode()
                    onStartChat()
                  }
                }
              })
            : null
        )
      )
    } catch {
      readerHost.replaceChildren(
        el(
          'div',
          { class: 'sbz-help-state' },
          el('span', {
            text: s.helpLoadError ?? 'Could not load this article inside the widget.'
          }),
          el(
            'a',
            {
              class: 'sbz-help-action',
              attrs: {
                href: `${articleBaseUrl}${summary.url}`,
                target: '_blank',
                rel: 'noopener noreferrer'
              }
            },
            s.helpOpenCenter ?? 'Open in Help Center'
          ),
          el('button', {
            type: 'button',
            class: 'sbz-help-action',
            text: s.helpBack ?? 'Back',
            on: { click: () => showBrowseMode() }
          })
        )
      )
    }
  }

  const renderArticleCards = (results: HelpSearchResult[], heading?: string) => {
    const nodes: Array<Node | string> = []
    if (heading) nodes.push(el('p', { class: 'sbz-help-label', text: heading }))
    for (const result of results) {
      nodes.push(
        el(
          'button',
          {
            type: 'button',
            class: 'sbz-help-result',
            on: { click: () => void openArticle(result) }
          },
          el('strong', { text: result.title }),
          el('span', { text: result.excerpt })
        )
      )
    }
    list.replaceChildren(...nodes)
  }

  const renderPopular = () => {
    if (popularArticles.length === 0) {
      list.replaceChildren()
      return
    }
    renderArticleCards(popularArticles, s.helpPopular ?? 'Popular articles')
  }

  const runSearch = async (q: string) => {
    const request = new AbortController()
    controller = request
    list.replaceChildren(
      el('p', { class: 'sbz-help-label', text: s.helpSearching ?? 'Searching…' })
    )
    try {
      const params = new URLSearchParams({ workspace, q, locale })
      const res = await fetch(`${apiUrl}/api/v1/public/help-center/search?${params}`, {
        signal: request.signal
      })
      if (!res.ok) throw new Error('Search failed')
      const data = (await res.json()) as { results: HelpSearchResult[] }
      if (controller !== request) return
      if (data.results.length === 0) {
        const emptyMsg = (s.helpNoResults ?? 'No articles found for "{query}".').replace(
          '{query}',
          q
        )
        list.replaceChildren(
          el(
            'div',
            { class: 'sbz-help-state' },
            el('span', { text: emptyMsg }),
            onStartChat
              ? el('button', {
                  type: 'button',
                  class: 'sbz-help-action',
                  text: s.helpAskInstead ?? 'Ask support instead',
                  on: { click: () => onStartChat(q) }
                })
              : null
          )
        )
        return
      }
      renderArticleCards(data.results, s.helpSearchResults ?? 'Search results')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (controller !== request) return
      list.replaceChildren(
        el(
          'div',
          { class: 'sbz-help-state' },
          el('span', { text: s.helpSearchError ?? "Couldn't search articles right now." }),
          el('button', {
            type: 'button',
            class: 'sbz-help-action',
            text: s.helpRetry ?? 'Retry',
            on: { click: () => void runSearch(q) }
          })
        )
      )
    } finally {
      if (controller === request) controller = null
    }
  }

  input.addEventListener('input', () => {
    cancelPendingSearch()
    clearButton.hidden = input.value.length === 0
    const q = input.value.trim()
    if (q.length < 2) {
      renderPopular()
      return
    }
    timer = window.setTimeout(() => void runSearch(q), 250)
  })

  // Load popular articles on mount; hide or report unavailable when disabled or empty.
  const handleUnavailable = () => {
    if (onUnavailable) onUnavailable()
    else root.hidden = true
  }
  void (async () => {
    try {
      const params = new URLSearchParams({ workspace, locale, limit: '10' })
      const res = await fetch(`${apiUrl}/api/v1/public/help-center/articles?${params}`)
      if (!res.ok) {
        handleUnavailable()
        return
      }
      const data = (await res.json()) as { enabled: boolean; articles: HelpSearchResult[] }
      if (!data.enabled || data.articles.length === 0) {
        handleUnavailable()
        return
      }
      popularArticles = data.articles
      if (input.value.trim().length < 2 && readerHost.hidden) renderPopular()
    } catch {
      handleUnavailable()
    }
  })()

  return root
}

export { createTabs } from './components/tabs'
