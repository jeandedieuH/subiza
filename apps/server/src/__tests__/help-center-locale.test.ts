import { describe, expect, test } from 'bun:test'
import { chooseLocalizedRows } from '../modules/help-center/locale'
import { renderPortalLoginPage } from '../modules/help-center/portal-auth'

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

describe('Private Help Portal login page', () => {
  test('uses clean relative action path without double slashes and escapes XSS', () => {
    const customDomainHtml = renderPortalLoginPage({
      title: 'Acme <script>alert(1)</script>',
      homeHref: '/',
      basePath: '',
      error: '<img src=x onerror=alert(1)>'
    })
    expect(customDomainHtml).toContain('action="/portal-auth/request"')
    expect(customDomainHtml).not.toContain('//portal-auth/')
    expect(customDomainHtml).not.toContain('<script>')
    expect(customDomainHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(customDomainHtml).toContain('&lt;img src=x onerror=alert(1)&gt;')

    const slugHtml = renderPortalLoginPage({
      title: 'Acme Docs',
      homeHref: '/help/acme',
      basePath: '/help/acme'
    })
    expect(slugHtml).toContain('action="/help/acme/portal-auth/request"')
  })
})
