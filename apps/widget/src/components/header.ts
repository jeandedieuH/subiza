import { el, iconSvg } from '../lib/dom'
import { loadWidgetChunk } from '../lib/helpers'
import type { WidgetStrings } from '../types'

export interface HeaderState {
  workspaceName: string
  logoUrl?: string | null | undefined
  subtitle: string
  wsConnected: boolean
  supportOnline: boolean
  isExpanded: boolean
  isDark: boolean
  isMuted: boolean
  canExport: boolean
  strings: WidgetStrings
}

interface HeaderHandlers {
  shadowRoot: ShadowRoot
  moduleBaseUrl: string
  onToggleExpand: () => void
  onToggleTheme: () => void
  onToggleMute: () => void
  onExport: () => void
  onClose: () => void
}

type MountHeaderMenuFn = (
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  state: HeaderState,
  handlers: HeaderHandlers,
  triggerEl: HTMLElement,
  onClose: () => void
) => () => void

export function createHeader(handlers: HeaderHandlers) {
  let latestInitial = 'S'
  let lastState: HeaderState | null = null
  let menuOpen = false
  let cleanupMenu: (() => void) | undefined

  const initialSpan = document.createTextNode(latestInitial)
  const logoImg = el('img', { attrs: { alt: '', hidden: '' } }) as HTMLImageElement

  const avatar = el(
    'div',
    { class: 'sbz-avatar', attrs: { 'aria-hidden': 'true' } },
    logoImg,
    initialSpan
  )
  logoImg.addEventListener('error', () => {
    logoImg.hidden = true
    avatar.classList.remove('sbz-avatar-img')
    initialSpan.textContent = latestInitial
  })

  const titleEl = el('p', { class: 'sbz-head-title' })
  const dot = el('span', { class: 'sbz-dot sbz-dot-off' })
  const statusTextEl = el('span')
  const presenceEl = el('span', { class: 'sbz-presence sbz-presence-off' }, dot, statusTextEl)
  const subEl = el('p', { class: 'sbz-head-sub' })
  const menuHost = el('div')

  const closeMenu = () => {
    menuOpen = false
    moreBtn.setAttribute('aria-expanded', 'false')
    cleanupMenu?.()
    cleanupMenu = undefined
  }

  const toggleMenu = () => {
    if (menuOpen || !lastState) return closeMenu()
    menuOpen = true
    moreBtn.setAttribute('aria-expanded', 'true')
    void loadWidgetChunk<{ mountHeaderMenu: MountHeaderMenuFn }>(
      handlers.moduleBaseUrl,
      'extras.js'
    ).then((mod) => {
      if (!menuOpen || !lastState) return
      cleanupMenu?.()
      cleanupMenu = mod.mountHeaderMenu(
        menuHost,
        handlers.shadowRoot,
        lastState,
        handlers,
        moreBtn,
        closeMenu
      )
    }, closeMenu)
  }

  const moreIcon = iconSvg('M5 12h.01M12 12h.01M19 12h.01', 16)
  moreIcon.setAttribute('stroke-width', '2.6')
  const moreBtn = el(
    'button',
    {
      type: 'button',
      class: 'sbz-hbtn',
      attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
      on: { click: toggleMenu }
    },
    moreIcon
  )
  const closeBtn = el(
    'button',
    { type: 'button', class: 'sbz-hbtn', on: { click: handlers.onClose } },
    iconSvg('M18 6L6 18M6 6l12 12', 16)
  )

  const root = el(
    'header',
    { class: 'sbz-head' },
    el(
      'div',
      { class: 'sbz-head-left' },
      avatar,
      el(
        'div',
        { class: 'sbz-head-meta' },
        el('div', { class: 'sbz-head-top' }, titleEl, presenceEl),
        subEl
      )
    ),
    el('div', { class: 'sbz-head-actions' }, moreBtn, closeBtn),
    menuHost
  )

  const update = (s: HeaderState) => {
    lastState = s
    latestInitial = (s.workspaceName.trim()[0] ?? 'S').toUpperCase()
    const safeLogo = s.logoUrl && /^https?:\/\//i.test(s.logoUrl.trim()) ? s.logoUrl.trim() : ''
    if (safeLogo) {
      if (logoImg.getAttribute('src') !== safeLogo) logoImg.setAttribute('src', safeLogo)
    } else {
      logoImg.removeAttribute('src')
    }
    logoImg.hidden = !safeLogo
    avatar.classList.toggle('sbz-avatar-img', Boolean(safeLogo))
    initialSpan.textContent = safeLogo ? '' : latestInitial

    const [kind, label] = !s.wsConnected
      ? ['connecting', s.strings.connecting]
      : s.supportOnline
        ? ['on', s.strings.online]
        : ['off', s.strings.offline]
    dot.className = `sbz-dot sbz-dot-${kind}`
    presenceEl.className = `sbz-presence sbz-presence-${kind}`
    statusTextEl.textContent = label
    titleEl.textContent = s.workspaceName

    const sub = s.subtitle.trim()
    subEl.textContent = sub
    subEl.hidden = !sub

    moreBtn.setAttribute('aria-label', s.strings.moreOptions)
    closeBtn.setAttribute('aria-label', s.strings.close)

    if (menuOpen) closeMenu()
  }

  return { root, update, closeMenu, destroy: closeMenu }
}
