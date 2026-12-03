import { marketingEnv } from '@subiza/env/marketing'

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

export interface SiteConfig {
  siteUrl: string
  platformUrl: string
  docsUrl: string
  githubUrl: string
  widgetWorkspaceId: string | undefined
  widgetHost: string
  contactWebhookUrl: string | undefined
  signupEnabled: boolean
}

// Validated at build/runtime by t3-env in @subiza/env/marketing — see packages/env/marketing.
export const siteConfig: SiteConfig = {
  siteUrl: stripTrailingSlash(marketingEnv.VITE_SITE_URL),
  platformUrl: stripTrailingSlash(marketingEnv.VITE_PLATFORM_URL),
  docsUrl: stripTrailingSlash(marketingEnv.VITE_DOCS_URL),
  githubUrl: stripTrailingSlash(marketingEnv.VITE_GITHUB_URL),
  widgetWorkspaceId: marketingEnv.VITE_WIDGET_WORKSPACE_ID,
  widgetHost: stripTrailingSlash(marketingEnv.VITE_WIDGET_HOST),
  contactWebhookUrl: marketingEnv.VITE_CONTACT_WEBHOOK_URL,
  signupEnabled: marketingEnv.VITE_SIGNUP_ENABLED
}

/** Build an absolute link targeting Subiza Cloud (apps/platform). */
export function getPlatformUrl(path = ''): string {
  if (!path) return siteConfig.platformUrl
  const normalized = path.startsWith('/') ? path : `/${path}`
  // When marketing points at a self-hosted instance with public sign-up disabled,
  // route /signup CTAs to /login instead of a closed registration form.
  if (!siteConfig.signupEnabled && normalized.startsWith('/signup')) {
    return `${siteConfig.platformUrl}/login`
  }
  return `${siteConfig.platformUrl}${normalized}`
}

/** Build a canonical URL for the marketing domain (apps/marketing). */
export function getSiteUrl(path = '/'): string {
  if (path === '/') return `${siteConfig.siteUrl}/`
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${siteConfig.siteUrl}${normalized}`
}
