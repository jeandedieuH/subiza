import { describe, expect, test } from 'bun:test'
import { isPublicWidgetCorsPath } from '../plugins/cors'

describe('widget & public help-center CORS policy', () => {
  test('allows cross-origin requests to widget and public help-center endpoints', () => {
    expect(isPublicWidgetCorsPath('/api/v1/widget/init')).toBe(true)
    expect(isPublicWidgetCorsPath('/widget/loader.js')).toBe(true)
    expect(isPublicWidgetCorsPath('/api/v1/public/help-center/articles')).toBe(true)
    expect(isPublicWidgetCorsPath('/api/v1/public/help-center/search')).toBe(true)
    expect(
      isPublicWidgetCorsPath('/api/v1/public/help-center/articles/getting-started/feedback')
    ).toBe(true)
    expect(isPublicWidgetCorsPath('/api/v1/csat')).toBe(true)
  })

  test('does not open authenticated workspace routes to wildcard CORS', () => {
    expect(isPublicWidgetCorsPath('/api/v1/workspaces/ws_1/contacts')).toBe(false)
    expect(isPublicWidgetCorsPath('/api/auth/session')).toBe(false)
  })
})
