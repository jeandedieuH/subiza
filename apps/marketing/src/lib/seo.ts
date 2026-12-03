import type { JSX } from 'react'
import { getSiteUrl } from '@/lib/site-config'

type JsonLdPrimitive = string | number | boolean | null
interface JsonLdObject {
  [key: string]: JsonLdValue | undefined
}
type JsonLdValue = JsonLdPrimitive | JsonLdObject | ReadonlyArray<JsonLdValue>

export interface BuildPageHeadOptions {
  title: string
  description: string
  path: string
  ogImagePath?: string | undefined
  jsonLd?: JsonLdObject | ReadonlyArray<JsonLdObject> | undefined
}

export function buildPageHead({
  title,
  description,
  path,
  ogImagePath = '/images/og-default.png',
  jsonLd
}: BuildPageHeadOptions) {
  const canonicalUrl = getSiteUrl(path)
  const ogImageUrl = getSiteUrl(ogImagePath)

  const scripts: Array<JSX.IntrinsicElements['script']> = jsonLd
    ? (Array.isArray(jsonLd) ? jsonLd : [jsonLd]).map((entry) => ({
        type: 'application/ld+json',
        children: JSON.stringify(entry)
      }))
    : []

  const meta: Array<JSX.IntrinsicElements['meta']> = [
    { title },
    { name: 'description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'Subiza' },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: canonicalUrl },
    { property: 'og:image', content: ogImageUrl },
    { property: 'og:image:width', content: '1200' },
    { property: 'og:image:height', content: '630' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: ogImageUrl }
  ]

  return {
    meta,
    links: [{ rel: 'canonical', href: canonicalUrl }],
    ...(scripts.length > 0 ? { scripts } : {})
  }
}
