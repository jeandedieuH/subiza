interface LocalizedRow {
  id: string
  locale: string
  translationGroupId?: string | null
}

function normalizeLocale(locale: string | null | undefined): string {
  return (locale ?? '').trim().toLowerCase().replace('_', '-')
}

function languagePart(locale: string): string {
  return normalizeLocale(locale).split('-')[0] ?? ''
}

function localeScore(candidate: string, requested: string, fallback: string): number {
  const normalized = normalizeLocale(candidate)
  const wanted = normalizeLocale(requested)
  const fallbackNormalized = normalizeLocale(fallback)
  if (!normalized) return 0
  if (normalized === wanted) return 100
  if (languagePart(normalized) && languagePart(normalized) === languagePart(wanted)) return 80
  if (normalized === fallbackNormalized) return 60
  if (languagePart(normalized) && languagePart(normalized) === languagePart(fallbackNormalized))
    return 40
  return 10
}

/**
 * Chooses one row per translation group: exact locale, regional language variant,
 * portal default locale, then any existing translation as a last-resort fallback.
 */
export function chooseLocalizedRows<T extends LocalizedRow>({
  rows,
  requestedLocale,
  defaultLocale
}: {
  rows: T[]
  requestedLocale: string
  defaultLocale: string
}): T[] {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = row.translationGroupId ?? row.id
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }

  return [...groups.values()].map(
    (group) =>
      [...group].sort(
        (a, b) =>
          localeScore(b.locale, requestedLocale, defaultLocale) -
          localeScore(a.locale, requestedLocale, defaultLocale)
      )[0] as T
  )
}

/** Collections are not versioned by translation groups, so fallback reorders rather than dropping content. */
export function sortCollectionsByLocale<
  T extends { locale: string; sortOrder?: number; title?: string }
>({
  rows,
  requestedLocale,
  defaultLocale
}: {
  rows: T[]
  requestedLocale: string
  defaultLocale: string
}): T[] {
  return [...rows].sort((a, b) => {
    const score =
      localeScore(b.locale, requestedLocale, defaultLocale) -
      localeScore(a.locale, requestedLocale, defaultLocale)
    if (score !== 0) return score
    const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    if (order !== 0) return order
    return (a.title ?? '').localeCompare(b.title ?? '')
  })
}
