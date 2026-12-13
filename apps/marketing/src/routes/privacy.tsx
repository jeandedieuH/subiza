import { createFileRoute } from '@tanstack/react-router'
import { LegalPage } from '@/components/layout/legal-page'
import { PRIVACY_META, PRIVACY_SECTIONS } from '@/content/legal'
import { buildPageHead } from '@/lib/seo'

export const Route = createFileRoute('/privacy')({
  head: () =>
    buildPageHead({
      title: 'Privacy Policy — Subiza',
      description: PRIVACY_META.subtitle,
      path: '/privacy'
    }),
  component: () => <LegalPage meta={PRIVACY_META} sections={PRIVACY_SECTIONS} />
})
