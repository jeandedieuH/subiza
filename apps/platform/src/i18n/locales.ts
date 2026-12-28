export const locales = ['en', 'fr', 'es', 'de', 'pt', 'rw', 'sw', 'ar', 'he'] as const
export type Locale = (typeof locales)[number]
export const sourceLocale: Locale = 'en'

const RTL_LOCALES = new Set(['ar', 'he', 'fa', 'ur'])

export function getDirection(locale: string): 'ltr' | 'rtl' {
  const base = locale.split('-')[0] ?? locale
  return RTL_LOCALES.has(base) ? 'rtl' : 'ltr'
}

export function localeDisplayName(locale: string): string {
  if (locale === 'rw') return 'Kinyarwanda'
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale
  } catch {
    return locale
  }
}

export function resolveLocale(candidate: string | null | undefined): Locale {
  if (!candidate) return sourceLocale
  if ((locales as readonly string[]).includes(candidate)) return candidate as Locale
  const base = candidate.split('-')[0] ?? ''
  return (locales as readonly string[]).includes(base) ? (base as Locale) : sourceLocale
}
