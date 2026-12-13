import { createFileRoute } from '@tanstack/react-router'
import { ChannelStrip } from '@/components/landing/channel-strip'
import { FinalCtaBand } from '@/components/landing/final-cta-band'
import { HeroSection } from '@/components/landing/hero-section'
import { HostingChoices } from '@/components/landing/hosting-choices'
import { InboxTour } from '@/components/landing/inbox-tour'
import { SupportHighlights } from '@/components/landing/support-highlights'
import { buildPageHead } from '@/lib/seo'
import { getSiteUrl, siteConfig } from '@/lib/site-config'

export const Route = createFileRoute('/')({
  head: () =>
    buildPageHead({
      title: 'Subiza — Customer support that feels human',
      description:
        'Bring chat, email, and WhatsApp into one shared inbox. Let AI draft replies while your support team stays in charge. Try Subiza Cloud free or self-host the Apache-2.0 core.',
      path: '/',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Subiza',
          url: getSiteUrl('/'),
          logo: getSiteUrl('/images/icon-trimmed.png'),
          sameAs: [siteConfig.githubUrl]
        },
        {
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: 'Subiza',
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web, Linux, Docker',
          license: 'https://www.apache.org/licenses/LICENSE-2.0',
          url: getSiteUrl('/'),
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
        }
      ]
    }),
  component: LandingPage
})

function LandingPage() {
  return (
    <>
      <HeroSection />
      <ChannelStrip />
      <InboxTour />
      <SupportHighlights />
      <HostingChoices />
      <FinalCtaBand />
    </>
  )
}
