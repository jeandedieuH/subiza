import { useLingui } from '@lingui/react/macro'
import { Globe } from 'lucide-react'
import { useState } from 'react'
import { Select } from '@/components/ui/select'
import { type Locale, loadCatalog, localeDisplayName, locales, saveLocale } from '@/i18n'

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { i18n, t } = useLingui()
  const [loading, setLoading] = useState(false)

  async function handleChange(nextLocale: Locale) {
    setLoading(true)
    try {
      saveLocale(nextLocale)
      await loadCatalog(nextLocale)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Select
      aria-label={t`Dashboard language`}
      disabled={loading}
      leadingIcon={!compact ? <Globe className="h-3.5 w-3.5 text-subtle-foreground" /> : undefined}
      value={i18n.locale}
      onChange={(e) => {
        void handleChange(e.target.value as Locale)
      }}
      className={compact ? 'min-w-36' : 'min-w-44'}
    >
      {locales.map((locale) => (
        <option key={locale} value={locale}>
          {localeDisplayName(locale)} ({locale.toUpperCase()})
        </option>
      ))}
    </Select>
  )
}
