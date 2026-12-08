import { i18n } from '@lingui/core'
import { detect, fromNavigator, fromStorage, fromUrl } from '@lingui/detect-locale'
import { getDirection, type Locale, resolveLocale, sourceLocale } from './locales'

export * from './locales'

export function detectLocale(): Locale {
  try {
    return resolveLocale(detect(fromUrl('lang'), fromStorage('lang'), fromNavigator()))
  } catch {
    return resolveLocale(detect(fromUrl('lang'), fromNavigator()))
  }
}

export async function loadCatalog(locale: Locale): Promise<void> {
  try {
    const { messages } = await import(`../locales/${locale}/messages.po`)
    i18n.loadAndActivate({ locale, messages })
  } catch {
    const { messages } = await import(`../locales/${sourceLocale}/messages.po`)
    i18n.loadAndActivate({ locale: sourceLocale, messages })
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = i18n.locale
    document.documentElement.dir = getDirection(i18n.locale)
  }
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem('lang', locale)
  } catch {
    // Ignore storage access errors in sandboxed frames
  }
  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href)
    url.searchParams.set('lang', locale)
    window.history.replaceState(window.history.state, '', url)
  }
}

export { i18n }
