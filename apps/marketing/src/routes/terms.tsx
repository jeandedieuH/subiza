import { createFileRoute } from '@tanstack/react-router'
import { LegalPage } from '@/components/layout/legal-page'
import { TERMS_META, TERMS_SECTIONS } from '@/content/legal'
import { buildPageHead } from '@/lib/seo'

export const Route = createFileRoute('/terms')({
  head: () =>
    buildPageHead({
      title: 'Terms of Service — Subiza',
      description: TERMS_META.subtitle,
      path: '/terms'
    }),
  component: () => <LegalPage meta={TERMS_META} sections={TERMS_SECTIONS} />
})
