import { el, iconSvg } from './lib/dom'
import { appendSheet } from './lib/sheet'

export interface HelpSearchResult {
  articleId: string
  title: string
  slug: string
  excerpt: string
  locale: string
  url: string
}

const SEARCH_ICON = ['M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', 'm21 21-4.35-4.35']
const CLEAR_ICON = ['M18 6 6 18', 'm6 6 12 12']

/** Help styles live in the lazy chunk so the core chat bundle stays within its size budget. */
export const HELP_CSS = `
.sbz-visually-hidden{position:absolute;clip-path:inset(50%);overflow:hidden;width:1px;height:1px;margin:-1px;padding:0;border:0;white-space:nowrap}
.sbz-help{display:grid;gap:7px}
.sbz-help-search{position:relative;display:flex;align-items:center}
.sbz-help-search>svg{position:absolute;inset-inline-start:12px;color:var(--sbz-text-muted);pointer-events:none}
.sbz-help-input{appearance:none;width:100%;min-height:40px;border:1px solid color-mix(in srgb,var(--sbz-text-muted) 70%,var(--sbz-input-border));border-radius:var(--sbz-radius-pill);background:var(--sbz-canvas);color:var(--sbz-text);font:inherit;font-size:14px;padding:8px 36px;transition:border-color var(--sbz-duration-base) var(--sbz-ease-out)}
.sbz-help-input::placeholder{color:var(--sbz-text-muted);opacity:1}
.sbz-help-input:hover{border-color:var(--sbz-text-muted)}
.sbz-help-input:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:2px;border-color:var(--sbz-brand)}
.sbz-help-input::-webkit-search-cancel-button{appearance:none;display:none}
.sbz-help-input::-ms-clear{display:none}
.sbz-help-clear{position:absolute;inset-inline-end:6px;width:28px;height:28px;border:0;border-radius:var(--sbz-radius-pill);background:transparent;color:var(--sbz-text-muted);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}
.sbz-help-clear[hidden]{display:none}
.sbz-help-clear:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-help-clear:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:1px}
.sbz-help-results{display:grid;gap:6px}
.sbz-help-result{display:grid;gap:5px;border:1px solid var(--sbz-border);background:var(--sbz-canvas);border-radius:var(--sbz-radius-md);padding:9px;text-decoration:none;color:var(--sbz-text)}
.sbz-help-result span{margin:0;font-size:12px;color:var(--sbz-text-muted)}
@media (pointer:coarse){.sbz-help-input{min-height:48px;font-size:16px}.sbz-help-clear{width:32px;height:32px}}
`

let helpSearchCount = 0

/** Lazy Help Center search UI; it is loaded only when the visitor opens the self-service tab. */
export function createHelpSearch({
  apiUrl,
  workspace,
  locale,
  articleBaseUrl,
  shadowRoot
}: {
  apiUrl: string
  workspace: string
  locale: string
  articleBaseUrl: string
  shadowRoot: ShadowRoot
}): HTMLElement {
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
      placeholder: 'Search help articles…',
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      enterkeyhint: 'search',
      'aria-controls': resultsId
    }
  }) as HTMLInputElement
  const list = el('div', { class: 'sbz-help-results', attrs: { id: resultsId } })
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
      ariaLabel: 'Clear search',
      on: {
        click: () => {
          input.value = ''
          cancelPendingSearch()
          clearButton.hidden = true
          list.replaceChildren()
          input.focus()
        }
      }
    },
    iconSvg(CLEAR_ICON, 13)
  )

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
    cancelPendingSearch()
    clearButton.hidden = input.value.length === 0
    const q = input.value.trim()
    if (q.length < 2) {
      list.replaceChildren()
      return
    }
    timer = window.setTimeout(async () => {
      const request = new AbortController()
      controller = request
      try {
        const params = new URLSearchParams({ workspace, q, locale })
        const res = await fetch(`${apiUrl}/api/v1/public/help-center/search?${params}`, {
          signal: request.signal
        })
        if (!res.ok) {
          if (controller === request) list.replaceChildren()
          return
        }
        const data = (await res.json()) as { results: HelpSearchResult[] }
        if (controller === request) render(data.results)
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          list.replaceChildren()
        }
      } finally {
        if (controller === request) controller = null
      }
    }, 250)
  })

  return el(
    'search',
    { class: 'sbz-help' },
    el('label', {
      class: 'sbz-visually-hidden',
      text: 'Search help articles',
      attrs: { for: inputId }
    }),
    el('div', { class: 'sbz-help-search' }, iconSvg(SEARCH_ICON, 15), input, clearButton),
    list
  )
}
