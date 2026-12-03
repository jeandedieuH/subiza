import { z } from 'zod'

function optionalNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const optionalUrlSchema = z.preprocess(optionalNonEmptyString, z.string().url().optional())
const optionalStringSchema = z.preprocess(optionalNonEmptyString, z.string().optional())

const siteEnvSchema = z.object({
  VITE_SITE_URL: optionalUrlSchema.default('https://example.com'),
  VITE_PLATFORM_URL: optionalUrlSchema.default('https://platform.example.com'),
  VITE_DOCS_URL: optionalUrlSchema.default('https://docs.example.com'),
  VITE_GITHUB_URL: optionalUrlSchema.default('https://github.com/subiza/subiza'),
  VITE_WIDGET_WORKSPACE_ID: optionalStringSchema,
  VITE_WIDGET_HOST: optionalUrlSchema.default('https://platform.example.com'),
  VITE_CONTACT_WEBHOOK_URL: optionalUrlSchema
})

function readRawEnv(): Record<string, string | undefined> {
  const metaEnv = typeof import.meta !== 'undefined' ? import.meta.env : undefined
  const procEnv = typeof process !== 'undefined' ? process.env : undefined

  return {
    VITE_SITE_URL: metaEnv?.VITE_SITE_URL ?? procEnv?.VITE_SITE_URL,
    VITE_PLATFORM_URL: metaEnv?.VITE_PLATFORM_URL ?? procEnv?.VITE_PLATFORM_URL,
    VITE_DOCS_URL: metaEnv?.VITE_DOCS_URL ?? procEnv?.VITE_DOCS_URL,
    VITE_GITHUB_URL: metaEnv?.VITE_GITHUB_URL ?? procEnv?.VITE_GITHUB_URL,
    VITE_WIDGET_WORKSPACE_ID:
      metaEnv?.VITE_WIDGET_WORKSPACE_ID ?? procEnv?.VITE_WIDGET_WORKSPACE_ID,
    VITE_WIDGET_HOST: metaEnv?.VITE_WIDGET_HOST ?? procEnv?.VITE_WIDGET_HOST,
    VITE_CONTACT_WEBHOOK_URL: metaEnv?.VITE_CONTACT_WEBHOOK_URL ?? procEnv?.VITE_CONTACT_WEBHOOK_URL
  }
}

const parsed = siteEnvSchema.parse(readRawEnv())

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
}

export const siteConfig: SiteConfig = {
  siteUrl: stripTrailingSlash(parsed.VITE_SITE_URL),
  platformUrl: stripTrailingSlash(parsed.VITE_PLATFORM_URL),
  docsUrl: stripTrailingSlash(parsed.VITE_DOCS_URL),
  githubUrl: stripTrailingSlash(parsed.VITE_GITHUB_URL),
  widgetWorkspaceId: parsed.VITE_WIDGET_WORKSPACE_ID,
  widgetHost: stripTrailingSlash(parsed.VITE_WIDGET_HOST),
  contactWebhookUrl: parsed.VITE_CONTACT_WEBHOOK_URL
}

/** Build an absolute link targeting Subiza Cloud (apps/platform). */
export function getPlatformUrl(path = ''): string {
  if (!path) return siteConfig.platformUrl
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${siteConfig.platformUrl}${normalized}`
}

/** Build a canonical URL for the marketing domain (apps/marketing). */
export function getSiteUrl(path = '/'): string {
  if (path === '/') return `${siteConfig.siteUrl}/`
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${siteConfig.siteUrl}${normalized}`
}
