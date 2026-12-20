import { el, iconSvg } from '../lib/dom'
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

const ICONS = {
  export: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  volOn: ['M11 5L6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7'],
  volOff: ['M11 5L6 9H2v6h4l5 4V5z', 'M22 9l-6 6', 'M16 9l6 6'],
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  sun: [
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4'
  ],
  expand: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
  compact: [
    'M8 3v3a2 2 0 0 1-2 2H3',
    'M21 8h-3a2 2 0 0 1-2-2V3',
    'M16 21v-3a2 2 0 0 1 2-2h3',
    'M3 16h3a2 2 0 0 1 2 2v3'
  ]
}

export function createHeader(handlers: {
  onToggleExpand: () => void
  onToggleTheme: () => void
  onToggleMute: () => void
  onExport: () => void
  onClose: () => void
}) {
  const initialSpan = document.createTextNode('S')
  const logoImg = el('img', {
    class: 'sbz-brand-logo',
    attrs: {
      alt: '',
      style: 'width:100%;height:100%;object-fit:cover;border-radius:inherit;display:none'
    }
  }) as HTMLImageElement
  logoImg.addEventListener('error', () => {
    logoImg.style.display = 'none'
  })
  const dot = el('span', { class: 'sbz-dot sbz-dot-off' })
  const avatar = el(
    'div',
    { class: 'sbz-avatar', attrs: { 'aria-hidden': 'true' } },
    logoImg,
    initialSpan,
    dot
  )
  const titleEl = el('p', { class: 'sbz-head-title' })
  const subEl = el('p', { class: 'sbz-head-sub' })
  const left = el(
    'div',
    { class: 'sbz-head-left' },
    avatar,
    el('div', { class: 'sbz-head-meta' }, titleEl, subEl)
  )

  const expBtn = el(
    'button',
    { type: 'button', class: 'sbz-hbtn', on: { click: handlers.onExport } },
    iconSvg(ICONS.export, 14)
  )
  const muteBtn = el('button', {
    type: 'button',
    class: 'sbz-hbtn',
    on: { click: handlers.onToggleMute }
  })
  const themeBtn = el('button', {
    type: 'button',
    class: 'sbz-hbtn',
    on: { click: handlers.onToggleTheme }
  })
  const sizeBtn = el('button', {
    type: 'button',
    class: 'sbz-hbtn sbz-hide-sm',
    on: { click: handlers.onToggleExpand }
  })
  const closeBtn = el('button', {
    type: 'button',
    class: 'sbz-close',
    text: '×',
    on: { click: handlers.onClose }
  })

  const root = el(
    'header',
    { class: 'sbz-head' },
    left,
    el('div', { class: 'sbz-head-actions' }, expBtn, muteBtn, themeBtn, sizeBtn, closeBtn)
  )

  const update = (s: HeaderState) => {
    const safeLogo = s.logoUrl && /^https?:\/\//i.test(s.logoUrl.trim()) ? s.logoUrl.trim() : null
    if (safeLogo) {
      if (logoImg.getAttribute('src') !== safeLogo) logoImg.setAttribute('src', safeLogo)
      logoImg.style.display = 'block'
      initialSpan.textContent = ''
    } else {
      logoImg.removeAttribute('src')
      logoImg.style.display = 'none'
      initialSpan.textContent = (s.workspaceName.trim()[0] ?? 'S').toUpperCase()
    }
    const dotClass = !s.wsConnected
      ? 'sbz-dot-connecting'
      : s.supportOnline
        ? 'sbz-dot-on'
        : 'sbz-dot-off'
    const statusLabel = !s.wsConnected
      ? (s.strings.connecting ?? 'Connecting...')
      : s.supportOnline
        ? s.strings.online
        : s.strings.offline
    dot.className = `sbz-dot ${dotClass}`
    titleEl.textContent = s.workspaceName
    subEl.textContent = `${statusLabel} · ${s.subtitle}`

    expBtn.hidden = !s.canExport
    expBtn.setAttribute('aria-label', s.strings.exportChat ?? 'Export transcript')

    muteBtn.setAttribute(
      'aria-label',
      s.isMuted ? (s.strings.unmute ?? 'Unmute') : (s.strings.mute ?? 'Mute')
    )
    muteBtn.replaceChildren(iconSvg(s.isMuted ? ICONS.volOff : ICONS.volOn, 14))

    themeBtn.setAttribute(
      'aria-label',
      s.isDark ? (s.strings.lightMode ?? 'Light mode') : (s.strings.darkMode ?? 'Dark mode')
    )
    themeBtn.replaceChildren(iconSvg(s.isDark ? ICONS.sun : ICONS.moon, 14))

    sizeBtn.setAttribute(
      'aria-label',
      s.isExpanded ? (s.strings.compact ?? 'Compact') : (s.strings.expand ?? 'Expand')
    )
    sizeBtn.replaceChildren(iconSvg(s.isExpanded ? ICONS.compact : ICONS.expand, 14))

    closeBtn.setAttribute('aria-label', s.strings.close)
  }

  return { root, update }
}
