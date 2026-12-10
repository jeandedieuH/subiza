import { createFileRoute } from '@tanstack/react-router'
import { AiEconomicsSpotlight } from '@/components/landing/ai-economics-spotlight'
import { DeveloperSpotlight } from '@/components/landing/developer-spotlight'
import { FinalCtaBand } from '@/components/landing/final-cta-band'
import { HeroSection } from '@/components/landing/hero-section'
import { MetricsStrip } from '@/components/landing/metrics-strip'
import { PillarsBento } from '@/components/landing/pillars-bento'
import { SecurityArchitectureBand } from '@/components/landing/security-architecture-band'
import { buildPageHead } from '@/lib/seo'
import { getSiteUrl, siteConfig } from '@/lib/site-config'

export const Route = createFileRoute('/')({
  head: () =>
    buildPageHead({
      title: 'Subiza — AI-Native, Self-Hostable Customer Support Platform',
      description:
        'Linear-grade inbox speed, a < 16 KB Shadow DOM widget, zero-markup BYOK + MCP agentic AI, and a two-container Postgres stack. Start free on Subiza Cloud or self-host with Docker Compose.',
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
          operatingSystem: 'Linux, Docker, Web',
          license: 'https://www.apache.org/licenses/LICENSE-2.0',
          url: getSiteUrl('/'),
          offers: {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'USD'
          }
        }
      ]
    }),
  component: LandingPage
})

function LandingPage() {
  return (
    <>
      <HeroSection />
      <MetricsStrip />
      <PillarsBento />
      <AiEconomicsSpotlight />
      <DeveloperSpotlight />
      <SecurityArchitectureBand />
      <FinalCtaBand />
    </>
  )
}
