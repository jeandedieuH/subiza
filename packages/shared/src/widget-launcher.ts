/**
 * Default launcher labels for the embeddable widget, kept in a lean module so
 * the server can localize `/api/v1/widget/config` responses without bundling
 * the widget's full locale catalog.
 */

export const DEFAULT_LAUNCHER_LABEL = 'Chat with us'

export const LAUNCHER_LABELS = {
  en: DEFAULT_LAUNCHER_LABEL,
  fr: 'Discutez avec nous',
  es: 'Chatea con nosotros',
  de: 'Chatte mit uns',
  pt: 'Converse conosco',
  rw: 'Vugana natwe',
  sw: 'Zungumza nasi',
  ar: 'تحدث معنا',
  he: 'שוחח איתנו'
} satisfies Record<string, string>

// Widened only for dynamic locale lookups; the exported map keeps exact keys
// so direct references such as LAUNCHER_LABELS.fr are not possibly undefined.
const launcherLabelsByLocale: Record<string, string> = LAUNCHER_LABELS

/** Resolves the default launcher label for a BCP-47 locale, falling back to English. */
export function resolveLauncherLabel(locale?: string): string {
  if (!locale) return DEFAULT_LAUNCHER_LABEL
  const base = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return launcherLabelsByLocale[base] ?? DEFAULT_LAUNCHER_LABEL
}
