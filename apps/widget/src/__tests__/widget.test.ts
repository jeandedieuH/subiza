import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { MOTION_TOKENS, RADIUS_TOKENS } from '@subiza/shared/design-tokens/foundation'
import { WIDGET_DARK_TOKENS, WIDGET_TOKENS } from '@subiza/shared/design-tokens/widget'
import { resolveActiveTab, TABS_CSS } from '../components/tabs'
import { EXTRAS_CSS, prefixLines, wrapSelection } from '../extras'
import { HELP_CSS } from '../help'
import { EN_STRINGS, isRtlLocale } from '../i18n'
import { INTERACTIVE_CSS } from '../interactive'
import { formatFileSize, hasMarkdownSyntax, resolveWidgetAttachmentUrl } from '../lib/helpers'
import { LOCALES } from '../locales'
import { isSafeUrl, parseMarkdown } from '../markdown'
import { isSafeHttpUrl, PRECHAT_CSS, shouldShowPrechat } from '../prechat'
import { CHAT_CSS } from '../styles/chat'
import { LOADER_CSS } from '../styles/loader'

describe('@subiza/widget markdown parser & XSS safety', () => {
  test('parses headings, lists, blockquotes, and fenced code blocks', () => {
    const md = [
      '# Welcome',
      '',
      '> Important note',
      '',
      '- First **bold** item',
      '- Second *italic* and ~~old~~ item',
      '',
      '1. Step `one`',
      '',
      '```ts',
      'const x = 1',
      '```'
    ].join('\n')

    const blocks = parseMarkdown(md)
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'quote', 'list', 'list', 'code'])
    expect(blocks[0]).toMatchObject({ type: 'heading', level: 1 })
    expect(blocks[2]).toMatchObject({ type: 'list', ordered: false })
    expect(blocks[3]).toMatchObject({ type: 'list', ordered: true })
    expect(blocks[4]).toMatchObject({ type: 'code', lang: 'ts', code: 'const x = 1' })
  })

  test('renders safe http/https/mailto links and rejects javascript/data XSS URLs', () => {
    expect(isSafeUrl('https://docs.subiza.xyz')).toBe(true)
    expect(isSafeUrl('mailto:help@subiza.xyz')).toBe(true)
    expect(isSafeUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false)

    const blocks = parseMarkdown(
      'Visit [docs](https://subiza.xyz) or [bad](javascript:alert(1)) or https://status.subiza.xyz'
    )
    expect(blocks[0]?.type).toBe('paragraph')
    if (blocks[0]?.type === 'paragraph') {
      const tokens = blocks[0].lines[0] ?? []
      const links = tokens.filter((t) => t.type === 'link')
      expect(links).toEqual([
        { type: 'link', label: 'docs', href: 'https://subiza.xyz' },
        { type: 'link', label: 'https://status.subiza.xyz', href: 'https://status.subiza.xyz' }
      ])
    }
  })
})

describe('@subiza/widget composer & media helpers', () => {
  test('wraps selections and prefixes list lines accurately', () => {
    expect(wrapSelection('hello world', 6, 11, '**', '**', 'bold')).toEqual({
      value: 'hello **world**',
      nextStart: 8,
      nextEnd: 13
    })
    expect(wrapSelection('hello ', 6, 6, '`', '`', 'code')).toEqual({
      value: 'hello `code`',
      nextStart: 7,
      nextEnd: 11
    })
    expect(prefixLines('one\ntwo', 0, 7, '- ')).toEqual({
      value: '- one\n- two',
      nextStart: 0,
      nextEnd: 11
    })
  })

  test('detects markdown syntax, formats sizes, and resolves widget attachment URLs', () => {
    expect(hasMarkdownSyntax('Plain greeting')).toBe(false)
    expect(hasMarkdownSyntax('Check **this** out')).toBe(true)
    expect(hasMarkdownSyntax('- list item')).toBe(true)
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2.0 KB')
    expect(formatFileSize(1_572_864)).toBe('1.5 MB')

    const url = resolveWidgetAttachmentUrl(
      'https://app.subiza.xyz/',
      {
        id: 'att_123',
        filename: 'voice.webm',
        mimeType: 'audio/webm',
        sizeBytes: 1200,
        url: '/api/v1/workspaces/ws_1/attachments/att_123'
      },
      'tok_abc',
      true
    )
    expect(url).toBe(
      'https://app.subiza.xyz/api/v1/widget/attachments/att_123?token=tok_abc&download=1'
    )
  })

  test('detects RTL locales and exposes English fallback strings', () => {
    expect(isRtlLocale('ar-SA')).toBe(true)
    expect(isRtlLocale('he')).toBe(true)
    expect(isRtlLocale('en-US')).toBe(false)
    expect(EN_STRINGS.quickPrompts.length).toBeGreaterThan(0)
    expect(EN_STRINGS.offline).toBe('Offline')
    expect(EN_STRINGS.connecting).toBe('Connecting...')
  })

  test('enforces hidden CSS rule, presence pill classes, and responsive 8-column emoji popover layout', () => {
    expect(CHAT_CSS).toContain('[hidden]{display:none!important}')
    expect(CHAT_CSS).toContain('.sbz-dot-on')
    expect(CHAT_CSS).toContain('.sbz-dot-off')
    expect(CHAT_CSS).toContain('.sbz-dot-connecting')
    expect(CHAT_CSS).toContain('.sbz-presence{')
    expect(CHAT_CSS).toContain('.sbz-presence-on')
    expect(CHAT_CSS).toContain('.sbz-presence-off')
    expect(CHAT_CSS).toContain('.sbz-presence-connecting')
    expect(CHAT_CSS).toContain('.sbz-avatar-img')
    expect(CHAT_CSS).not.toContain('.sbz-menu{')

    expect(EXTRAS_CSS).toContain('.sbz-menu{')
    expect(EXTRAS_CSS).toContain('.sbz-menu-item{')
    expect(EXTRAS_CSS).toContain('.sbz-menu-sep{')
    expect(EXTRAS_CSS).toContain('width:min(296px,100%)')
    expect(EXTRAS_CSS).toContain('grid-template-columns:repeat(8,minmax(0,1fr))')
  })

  test('ships accessible help-search, popular list, and reader styling', () => {
    expect(HELP_CSS).toContain('.sbz-visually-hidden')
    expect(HELP_CSS).toContain('.sbz-help-input')
    expect(HELP_CSS).toContain('.sbz-help-input:focus-visible')
    expect(HELP_CSS).toContain('.sbz-help-clear[hidden]')
    expect(HELP_CSS).toContain('.sbz-help-clear:focus-visible')
    expect(HELP_CSS).toContain('.sbz-help-reader')
    expect(HELP_CSS).toContain('.sbz-help-state')
  })

  test('gates chat and articles tabs on public article availability and keeps tab styles in the lazy chunk', () => {
    expect(resolveActiveTab('chat', false)).toBe('chat')
    expect(resolveActiveTab('articles', false)).toBe('chat')
    expect(resolveActiveTab('chat', true)).toBe('chat')
    expect(resolveActiveTab('articles', true)).toBe('articles')

    expect(TABS_CSS).toContain('.sbz-tabs')
    expect(TABS_CSS).toContain('.sbz-tab')
    expect(TABS_CSS).toContain('.sbz-tab[aria-selected=true]')
    expect(TABS_CSS).toContain('.sbz-tab-dot')
    expect(CHAT_CSS).not.toContain('.sbz-tabs{')

    expect(EN_STRINGS.tabChat).toBe('Chat')
    expect(EN_STRINGS.tabArticles).toBe('Articles')

    const chatSource = readFileSync(new URL('../chat.ts', import.meta.url), 'utf8')
    expect(chatSource).toContain('branding.hasPublicArticles')
    expect(chatSource).toContain('createTabs')
    expect(chatSource).toContain('createHelpSearch')
    expect(chatSource).toContain("activeTab = 'chat'")
    expect(chatSource).toContain("ctx.moduleBaseUrl, 'help.js'")
  })

  test('evaluates pre-chat visibility and validates safe privacy URLs', () => {
    expect(PRECHAT_CSS).toContain('.sbz-prechat-skip')
    expect(PRECHAT_CSS).toContain('.sbz-followup')

    expect(
      shouldShowPrechat({
        config: { enabled: false },
        supportOnline: true,
        hasIdentity: false,
        dismissed: false
      })
    ).toBe(false)

    expect(
      shouldShowPrechat({
        config: { enabled: true, displayMode: 'always' },
        supportOnline: true,
        hasIdentity: false,
        dismissed: false
      })
    ).toBe(true)

    expect(
      shouldShowPrechat({
        config: { enabled: true, displayMode: 'offline' },
        supportOnline: true,
        hasIdentity: false,
        dismissed: false
      })
    ).toBe(false)

    expect(
      shouldShowPrechat({
        config: { enabled: true, displayMode: 'offline' },
        supportOnline: false,
        hasIdentity: false,
        dismissed: false
      })
    ).toBe(true)

    expect(
      shouldShowPrechat({
        config: { enabled: true, displayMode: 'always' },
        supportOnline: false,
        hasIdentity: true,
        dismissed: false
      })
    ).toBe(false)

    expect(
      shouldShowPrechat({
        config: { enabled: true, displayMode: 'always' },
        supportOnline: false,
        hasIdentity: false,
        dismissed: true
      })
    ).toBe(false)

    expect(isSafeHttpUrl('https://subiza.xyz/privacy')).toBe(true)
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false)
  })
})

describe('@subiza/widget launcher, badges & lazy-chunk CSS boundaries', () => {
  test('launcher pill ships label expansion styles and token vars in the eager loader css', () => {
    expect(LOADER_CSS).toContain('[hidden]{display:none!important}')
    expect(LOADER_CSS).toContain('.sbz-launcher')
    expect(LOADER_CSS).toContain('.sbz-label')
    expect(LOADER_CSS).toContain('.sbz-labeled')
    expect(LOADER_CSS).toContain('border-radius:var(--sbz-radius-pill)')
    // Ensure inlined BASE_VARS stay in sync with shared widget/foundation tokens.
    expect(LOADER_CSS).toContain(`--sbz-brand:${WIDGET_TOKENS.brand};`)
    expect(LOADER_CSS).toContain(`--sbz-brand-fg:${WIDGET_TOKENS.brandForeground};`)
    expect(LOADER_CSS).toContain(`--sbz-canvas:${WIDGET_TOKENS.canvas};`)
    expect(LOADER_CSS).toContain(`--sbz-danger:${WIDGET_TOKENS.danger};`)
    expect(LOADER_CSS).toContain(`--sbz-radius-pill:${RADIUS_TOKENS.pill};`)
    expect(LOADER_CSS).toContain(`--sbz-duration-base:${MOTION_TOKENS.durationBase};`)
    expect(LOADER_CSS).toContain(`--sbz-ease-out:${MOTION_TOKENS.easeOut};`)
  })

  test('unread badge and pop animation live in the core chat css', () => {
    expect(CHAT_CSS).toContain('.sbz-badge{')
    expect(CHAT_CSS).toContain('@keyframes sbz-badgepop')
    expect(CHAT_CSS).toContain('.sbz-badge-pop')
  })

  test('widget uses brand-neutral surfaces, dynamic brand tokens, and contrast-safe contact accents', () => {
    const markdownSource = readFileSync(new URL('../markdown.ts', import.meta.url), 'utf8')
    const chatSource = readFileSync(new URL('../chat.ts', import.meta.url), 'utf8')
    // Ensure Subiza's forest-green palette never leaks into branded customer widgets.
    expect(CHAT_CSS).not.toContain('#10241F')
    expect(CHAT_CSS).not.toContain('#19332C')
    expect(markdownSource).not.toContain('#12382f')
    expect(CHAT_CSS).not.toContain('--sbz-panel')
    expect(INTERACTIVE_CSS).not.toContain('--sbz-panel')
    expect(CHAT_CSS).toContain('.sbz-wrap{--sbz-brand-subtle:color-mix(in srgb,var(--sbz-brand)')
    expect(CHAT_CSS).toContain(
      `.sbz-wrap.sbz-dark{--sbz-canvas:${WIDGET_DARK_TOKENS.canvas};--sbz-body:${WIDGET_DARK_TOKENS.body};--sbz-surface:${WIDGET_DARK_TOKENS.surface};--sbz-text:${WIDGET_DARK_TOKENS.text};--sbz-text-muted:${WIDGET_DARK_TOKENS.textMuted};--sbz-text-faint:${WIDGET_DARK_TOKENS.textFaint};--sbz-icon:${WIDGET_DARK_TOKENS.icon};--sbz-border:${WIDGET_DARK_TOKENS.border};--sbz-input-border:${WIDGET_DARK_TOKENS.inputBorder};--sbz-muted-wash:${WIDGET_DARK_TOKENS.mutedWash};--sbz-overlay-shadow:${WIDGET_DARK_TOKENS.overlayShadow};`
    )
    expect(chatSource).toContain(
      `isDark ? '${WIDGET_DARK_TOKENS.surface}' : '${WIDGET_TOKENS.canvas}'`
    )
    expect(CHAT_CSS).toContain('.sbz-btn:disabled{background:var(--sbz-muted-wash)')
    expect(CHAT_CSS).toContain(
      '.sbz-msg-contact .sbz-quote{border-color:color-mix(in srgb,var(--sbz-brand-fg) 26%,#0000)'
    )
    expect(CHAT_CSS).toContain('.sbz-status-read{color:inherit;')
    expect(chatSource).toContain("wrapEl.style.setProperty('--sbz-brand-text'")
    expect(chatSource).toContain("wrapEl.style.setProperty('--sbz-brand-fg'")
  })

  test('interactive payload styles ship in the lazy chunk, not the core bundle', () => {
    expect(CHAT_CSS).not.toContain('.sbz-interactive{')
    expect(INTERACTIVE_CSS).toContain('.sbz-interactive{')
    expect(INTERACTIVE_CSS).toContain('.sbz-option')
    expect(INTERACTIVE_CSS).toContain('.sbz-interactive-form')
  })

  test('help result cards are styled in both lazy chunks that render them', () => {
    // interactive.js article cards and help.js search results share the card look.
    expect(INTERACTIVE_CSS).toContain('.sbz-help-result')
    expect(HELP_CSS).toContain('.sbz-help-result')
  })

  test('openChat aria string is present in English and every shipped locale', () => {
    expect(EN_STRINGS.openChat).toBeTruthy()
    for (const locale of Object.keys(LOCALES)) {
      expect((LOCALES[locale] as Record<string, unknown>).openChat).toBeTruthy()
    }
  })

  test('every shipped locale defines all EN_STRINGS keys and matches the full locale keyset', () => {
    const requiredKeys = Object.keys(EN_STRINGS) as Array<keyof typeof EN_STRINGS>
    const localeNames = Object.keys(LOCALES).sort()
    expect(localeNames).toEqual(['ar', 'de', 'es', 'fr', 'he', 'pt', 'rw', 'sw'])
    const referenceKeys = Object.keys(LOCALES.fr ?? {}).sort() as Array<
      keyof (typeof LOCALES)[string]
    >
    for (const key of requiredKeys) {
      expect(referenceKeys, `Locale keyset missing EN_STRINGS key ${key}`).toContain(key)
    }
    for (const [locale, bundle] of Object.entries(LOCALES)) {
      expect(Object.keys(bundle).sort(), `Keyset mismatch in locale ${locale}`).toEqual(
        referenceKeys
      )
      for (const key of referenceKeys) {
        const value = bundle[key]
        expect(value, `Missing ${locale}.${key}`).toBeDefined()
        if (Array.isArray(value)) {
          expect(value.length, `Empty array ${locale}.${key}`).toBeGreaterThan(0)
          for (const item of value) {
            expect(item.trim().length, `Empty array entry in ${locale}.${key}`).toBeGreaterThan(0)
          }
        } else {
          expect(String(value).trim().length, `Empty string ${locale}.${key}`).toBeGreaterThan(0)
        }
      }
    }
  })
})

describe('@subiza/widget embed lifecycle contract', () => {
  const loaderSource = readFileSync(new URL('../loader.ts', import.meta.url), 'utf8')
  const chatSource = readFileSync(new URL('../chat.ts', import.meta.url), 'utf8')
  const providerSource = readFileSync(
    new URL('../../../../packages/sdk-react/src/SubizaProvider.tsx', import.meta.url),
    'utf8'
  )
  const embedRuntimeSource = readFileSync(
    new URL('../../../../packages/sdk-core/src/embed-runtime.ts', import.meta.url),
    'utf8'
  )

  test('loader exports explicit mount/destroy lifecycle instead of relying on module re-execution', () => {
    expect(loaderSource).toContain('export function mountWidget')
    expect(loaderSource).toContain('export function destroyWidget')
    expect(loaderSource).toContain('activeWidget?.destroy()')
    expect(loaderSource).toContain('host.remove()')
    expect(loaderSource).not.toContain("createElement('script')")
  })

  test('chat returns a controller that closes realtime resources and restores document title', () => {
    expect(chatSource).toContain('return { updateSettings, destroy }')
    expect(chatSource).toContain('ws = null')
    expect(chatSource).toContain('socket?.close()')
    expect(chatSource).toContain("window.visualViewport?.removeEventListener('resize', syncWrap)")
    expect(chatSource).toContain('window.clearTimeout(reconnectTimer)')
    expect(chatSource).toContain('window.clearTimeout(typingTimer)')
    expect(chatSource).toContain('proactiveTimers.clear()')
    expect(chatSource).toContain('window.clearInterval(pingTimer)')
    expect(chatSource).toContain('header.destroy()')
    expect(chatSource).toContain('composer.destroy()')
    expect(chatSource).toContain('syncTitleBadge()')
  })

  test('react provider delegates to the shared runtime that drives the exported lifecycle API', () => {
    expect(providerSource.startsWith("'use client'")).toBe(true)
    expect(providerSource).toContain('@subiza/core/embed')
    expect(providerSource).toContain('mountSubizaWidget')
    expect(providerSource).toContain('controller.destroy()')
    expect(embedRuntimeSource).toContain('/widget/loader.js')
    expect(embedRuntimeSource).toContain('widgetModule.mountWidget')
    expect(embedRuntimeSource).toContain('widgetModule.destroyWidget()')
    expect(providerSource).not.toContain("createElement('script')")
    expect(embedRuntimeSource).not.toContain("createElement('script')")
  })

  test('loader applies left/right placement before chat.js loads and chat preserves workspace fallback', () => {
    expect(LOADER_CSS).toContain('.sbz-left{')
    expect(loaderSource).toContain("d.position === 'left' || d.position === 'right'")
    expect(loaderSource).toContain(
      "wrap.classList.toggle('sbz-left', (settings.position ?? configPosition) === 'left')"
    )
    expect(loaderSource).toContain('configPosition = config.position')
    expect(chatSource).toContain('resolveActivePosition')
    expect(chatSource).toContain('branding.position')
  })

  test('loader lazy-loads visibility rules, hides only the launcher, and supports hide/show overrides', () => {
    expect(loaderSource).toContain('d.hideLauncher !== undefined')
    expect(loaderSource).toContain("cmd === 'hide' || cmd === 'show'")
    expect(loaderSource).toContain(
      "resolveModuleUrl(scriptConfig.scriptSrc, apiBase, 'visibility.js')"
    )
    expect(loaderSource).toContain('launcher.hidden = hidden')
    expect(loaderSource).toContain('visWatcher?.destroy()')
    const visibilitySource = readFileSync(new URL('../visibility.ts', import.meta.url), 'utf8')
    expect(visibilitySource).toContain('evaluateWidgetLocation')
    expect(visibilitySource).toContain("window.addEventListener('popstate', evaluate)")
    expect(visibilitySource).toContain("window.addEventListener('hashchange', evaluate)")
    expect(visibilitySource).toContain('history.pushState = nextPush')
    expect(visibilitySource).toContain('history.replaceState = nextReplace')
  })

  test('prechat module maps phone fields to tel, captures name & phone, and provides an anonymous skip action', () => {
    const prechatSource = readFileSync(new URL('../prechat.ts', import.meta.url), 'utf8')
    expect(prechatSource).toContain("field.type === 'phone' ? 'tel'")
    expect(prechatSource).toContain('config.requireName')
    expect(prechatSource).toContain('values.phone')
    expect(prechatSource).toContain('Your name (optional)')
    expect(prechatSource).toContain('Skip & chat anonymously')
  })

  test('proactive triggers warm chat for first-time visitors, support track(), and isolate per-trigger seen state', () => {
    const extrasSource = readFileSync(new URL('../extras.ts', import.meta.url), 'utf8')
    expect(loaderSource).toContain('config.hasProactiveTriggers')
    expect(loaderSource).toContain("cmd === 'track'")
    expect(loaderSource).toContain('onTrack')
    expect(extrasSource).toContain('subiza_proactive_seen_')
    expect(extrasSource).toContain('seenTriggerIds')
    expect(extrasSource).toContain('mountProactiveTeaser')
    expect(EXTRAS_CSS).toContain('.sbz-proactive{')
  })
})
