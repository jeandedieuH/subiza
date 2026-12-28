import { el, iconSvg } from '../lib/dom'
import { appendSheet } from '../lib/sheet'
import type { WidgetStrings } from '../types'

export type WidgetTab = 'chat' | 'articles'

export interface TabsState {
  activeTab: WidgetTab
  visible: boolean
  hasUnreadChat: boolean
  strings: WidgetStrings
}

/** Tab bar styles live in the lazy help chunk so chat-only widgets skip them. */
export const TABS_CSS = `
.sbz-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:6px 10px;background:var(--sbz-canvas);border-bottom:1px solid var(--sbz-border);flex-shrink:0}
.sbz-tab{appearance:none;position:relative;border:0;border-radius:var(--sbz-radius-lg);background:transparent;color:var(--sbz-text-muted);font:inherit;font-size:12.5px;font-weight:600;padding:6px 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;transition:background-color .15s,color .15s}
.sbz-tab:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-tab[aria-selected=true]{background:var(--sbz-brand-subtle);color:var(--sbz-brand-text)}
.sbz-tab:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:-2px}
.sbz-tab-dot{width:7px;height:7px;border-radius:50%;background:var(--sbz-danger);flex-shrink:0}
`

const CHAT_ICON = 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'
const ARTICLES_ICON = [
  'M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20',
  'M8 7h8',
  'M8 11h6'
]

/** Falls back to chat whenever the workspace has no public articles to show. */
export function resolveActiveTab(current: WidgetTab, hasPublicArticles: boolean): WidgetTab {
  return hasPublicArticles ? current : 'chat'
}

export function createTabs({
  shadowRoot,
  onSelect
}: {
  shadowRoot: ShadowRoot
  onSelect: (tab: WidgetTab) => void
}) {
  appendSheet(shadowRoot, TABS_CSS, 'tabs')
  const chatLabel = el('span')
  const unreadDot = el('span', {
    class: 'sbz-tab-dot',
    hidden: true,
    attrs: { 'aria-hidden': 'true' }
  })
  const articlesLabel = el('span')

  const chatBtn = el(
    'button',
    {
      type: 'button',
      class: 'sbz-tab',
      attrs: {
        id: 'sbz-tab-chat',
        role: 'tab',
        'aria-controls': 'sbz-panel-chat',
        'aria-selected': 'true',
        tabindex: '0'
      },
      on: { click: () => onSelect('chat') }
    },
    iconSvg(CHAT_ICON, 14),
    chatLabel,
    unreadDot
  )

  const articlesBtn = el(
    'button',
    {
      type: 'button',
      class: 'sbz-tab',
      attrs: {
        id: 'sbz-tab-articles',
        role: 'tab',
        'aria-controls': 'sbz-panel-articles',
        'aria-selected': 'false',
        tabindex: '-1'
      },
      on: { click: () => onSelect('articles') }
    },
    iconSvg(ARTICLES_ICON, 14),
    articlesLabel
  )

  const handleKeyDown = (e: Event) => {
    const ke = e as KeyboardEvent
    let target: WidgetTab | null = null
    if (ke.key === 'ArrowLeft' || ke.key === 'ArrowRight') {
      target = chatBtn.getAttribute('aria-selected') === 'true' ? 'articles' : 'chat'
    } else if (ke.key === 'Home') {
      target = 'chat'
    } else if (ke.key === 'End') {
      target = 'articles'
    }
    if (!target) return
    ke.preventDefault()
    onSelect(target)
    ;(target === 'chat' ? chatBtn : articlesBtn).focus()
  }

  const root = el(
    'div',
    {
      class: 'sbz-tabs',
      hidden: true,
      attrs: { role: 'tablist' },
      on: { keydown: handleKeyDown }
    },
    chatBtn,
    articlesBtn
  )

  const update = (state: TabsState) => {
    root.hidden = !state.visible
    const isChat = state.activeTab === 'chat'
    chatBtn.setAttribute('aria-selected', String(isChat))
    chatBtn.setAttribute('tabindex', isChat ? '0' : '-1')
    articlesBtn.setAttribute('aria-selected', String(!isChat))
    articlesBtn.setAttribute('tabindex', !isChat ? '0' : '-1')
    chatLabel.textContent = state.strings.tabChat
    articlesLabel.textContent = state.strings.tabArticles
    unreadDot.hidden = !state.hasUnreadChat || isChat
  }

  return { root, update }
}
