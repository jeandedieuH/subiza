import { describe, expect, test } from 'bun:test'
import { chooseLocalizedRows } from '../modules/help-center/locale'

describe('Help Center locale fallback', () => {
  test('prefers exact locale, then regional variant, then portal default per translation group', () => {
    const rows = [
      { id: 'fr-ca', locale: 'fr-CA', translationGroupId: 'g1' },
      { id: 'fr-fr', locale: 'fr-FR', translationGroupId: 'g1' },
      { id: 'en', locale: 'en', translationGroupId: 'g1' }
    ]
    expect(
      chooseLocalizedRows({ rows, requestedLocale: 'fr-CA', defaultLocale: 'en' })[0]?.id
    ).toBe('fr-ca')
    expect(
      chooseLocalizedRows({
        rows: rows.filter((row) => row.id !== 'fr-ca'),
        requestedLocale: 'fr-CA',
        defaultLocale: 'en'
      })[0]?.id
    ).toBe('fr-fr')
    expect(
      chooseLocalizedRows({
        rows: rows.filter((row) => row.id === 'en'),
        requestedLocale: 'fr-CA',
        defaultLocale: 'en'
      })[0]?.id
    ).toBe('en')
  })

  test('keeps untranslated groups visible as last-resort fallback', () => {
    const rows = [
      { id: 'a-de', locale: 'de', translationGroupId: 'a' },
      { id: 'b-en', locale: 'en', translationGroupId: 'b' }
    ]
    const chosen = chooseLocalizedRows({ rows, requestedLocale: 'fr', defaultLocale: 'en' })
    expect(chosen.map((row) => row.id).sort()).toEqual(['a-de', 'b-en'])
  })
})
