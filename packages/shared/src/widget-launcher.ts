/**
 * Default launcher labels for the embeddable widget, kept in a lean module so
 * the server can localize `/api/v1/widget/config` responses without bundling
 * the widget's full locale catalog.
 */

export const DEFAULT_LAUNCHER_LABEL = 'Chat with us'

export const LAUNCHER_LABELS: Record<string, string> = {
  en: DEFAULT_LAUNCHER_LABEL,
  fr: 'Discutez avec nous',
  es: 'Chatea con nosotros',
  de: 'Chatte mit uns',
  rw: 'Vugana natwe',
  ar: 'تحدث معنا',
  he: 'שוחח איתנו'
}

/** Resolves the default launcher label for a BCP-47 locale, falling back to English. */
export function resolveLauncherLabel(locale?: string): string {
  if (!locale) return DEFAULT_LAUNCHER_LABEL
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return LAUNCHER_LABELS[base] ?? DEFAULT_LAUNCHER_LABEL
}
