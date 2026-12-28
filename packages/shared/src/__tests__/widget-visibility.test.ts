import { describe, expect, test } from 'bun:test'
import {
  evaluateWidgetVisibility,
  isHostQualifiedVisibilityPattern,
  matchesWidgetVisibilityPattern,
  normalizeWidgetVisibility
} from '../widget-visibility'

describe('widget page visibility matcher', () => {
  test('matches exact paths with normalized trailing slashes and case-insensitivity', () => {
    expect(matchesWidgetVisibilityPattern('/checkout', 'https://shop.example.com/checkout')).toBe(
      true
    )
    expect(matchesWidgetVisibilityPattern('/checkout', 'https://shop.example.com/checkout/')).toBe(
      true
    )
    expect(matchesWidgetVisibilityPattern('/checkout/', '/Checkout')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/checkout', '/checkout?step=2')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/checkout', '/checkout/success')).toBe(false)
    expect(matchesWidgetVisibilityPattern('/', 'https://example.com/')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/', 'https://example.com/pricing')).toBe(false)
  })

  test('matches wildcard paths and query strings cleanly', () => {
    expect(matchesWidgetVisibilityPattern('/checkout/*', '/checkout/step-1')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/checkout/*', '/checkout/a/b/c')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/checkout/*', '/checkout')).toBe(false)
    expect(matchesWidgetVisibilityPattern('/checkout*', '/checkout')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/checkout*', '/checkout/step-1')).toBe(true)
    expect(
      matchesWidgetVisibilityPattern('*/embed/*', 'https://app.example.com/v2/embed/123')
    ).toBe(true)
    expect(matchesWidgetVisibilityPattern('/pricing?embed=1', '/pricing?embed=1')).toBe(true)
    expect(matchesWidgetVisibilityPattern('/pricing?embed=1', '/pricing?embed=0')).toBe(false)
    expect(matchesWidgetVisibilityPattern('/pricing?embed=*', '/pricing?embed=true')).toBe(true)
  })

  test('supports host-qualified patterns and subdomain wildcards', () => {
    expect(isHostQualifiedVisibilityPattern('docs.example.com/*')).toBe(true)
    expect(isHostQualifiedVisibilityPattern('*.staging.example.com')).toBe(true)
    expect(isHostQualifiedVisibilityPattern('https://app.example.com/billing')).toBe(true)
    expect(isHostQualifiedVisibilityPattern('/docs/*')).toBe(false)
    expect(isHostQualifiedVisibilityPattern('*/embed/*')).toBe(false)

    expect(
      matchesWidgetVisibilityPattern('docs.example.com/*', 'https://docs.example.com/api/auth')
    ).toBe(true)
    expect(
      matchesWidgetVisibilityPattern('docs.example.com/*', 'https://app.example.com/api/auth')
    ).toBe(false)
    expect(
      matchesWidgetVisibilityPattern('checkout.example.com', 'https://checkout.example.com/step-2')
    ).toBe(true)
    expect(
      matchesWidgetVisibilityPattern('*.staging.example.com', 'https://web.staging.example.com/app')
    ).toBe(true)
    // Host-qualified rules cannot match path-only URLs without a host.
    expect(matchesWidgetVisibilityPattern('docs.example.com/*', '/api/auth')).toBe(false)
  })

  test('evaluates all, exclude, and include visibility modes', () => {
    expect(evaluateWidgetVisibility(undefined, '/checkout')).toEqual({
      visible: true,
      matchedPattern: null
    })
    expect(evaluateWidgetVisibility({ mode: 'all', patterns: ['/checkout'] }, '/checkout')).toEqual(
      {
        visible: true,
        matchedPattern: null
      }
    )

    expect(
      evaluateWidgetVisibility(
        { mode: 'exclude', patterns: ['/checkout', '/login*'] },
        'https://example.com/checkout'
      )
    ).toEqual({
      visible: false,
      matchedPattern: '/checkout'
    })
    expect(
      evaluateWidgetVisibility(
        { mode: 'exclude', patterns: ['/checkout', '/login*'] },
        'https://example.com/pricing'
      )
    ).toEqual({
      visible: true,
      matchedPattern: null
    })

    expect(
      evaluateWidgetVisibility(
        { mode: 'include', patterns: ['/app/*', '/pricing'] },
        'https://example.com/app/inbox'
      )
    ).toEqual({
      visible: true,
      matchedPattern: '/app/*'
    })
    expect(
      evaluateWidgetVisibility(
        { mode: 'include', patterns: ['/app/*', '/pricing'] },
        'https://example.com/blog/post'
      )
    ).toEqual({
      visible: false,
      matchedPattern: null
    })
    expect(
      evaluateWidgetVisibility({ mode: 'include', patterns: [] }, 'https://example.com/pricing')
    ).toEqual({
      visible: false,
      matchedPattern: null
    })
  })

  test('normalizes persisted visibility config by trimming and deduplicating patterns', () => {
    expect(
      normalizeWidgetVisibility({
        mode: 'exclude',
        patterns: ['  /checkout  ', '', '/Checkout', '/login/*']
      })
    ).toEqual({
      mode: 'exclude',
      patterns: ['/checkout', '/login/*']
    })
    expect(normalizeWidgetVisibility(undefined)).toEqual({
      mode: 'all',
      patterns: []
    })
  })
})
