import { createFileRoute } from '@tanstack/react-router'
import { AiMcpFeatureSection } from '@/components/features/ai-mcp-feature-section'
import { ChannelsFeatureSection } from '@/components/features/channels-feature-section'
import { FeaturesHero } from '@/components/features/features-hero'
import { FeaturesSubnav } from '@/components/features/features-subnav'
import { HelpCenterFeatureSection } from '@/components/features/help-center-feature-section'
import { InboxFeatureSection } from '@/components/features/inbox-feature-section'
import { SecuritySelfHostSection } from '@/components/features/security-selfhost-section'
import { WidgetFeatureSection } from '@/components/features/widget-feature-section'
import { WorkflowsApiFeatureSection } from '@/components/features/workflows-api-feature-section'
import { FinalCtaBand } from '@/components/landing/final-cta-band'
import { buildPageHead } from '@/lib/seo'

export const Route = createFileRoute('/features')({
  head: () =>
    buildPageHead({
      title: 'Support features — Subiza',
      description:
        'See how a shared inbox, custom chat widget, reviewed AI actions, customer channels, help center publishing, and workflows carry a support conversation from first question to final reply.',
      path: '/features'
    }),
  component: FeaturesPage
})

function FeaturesPage() {
  return (
    <>
      <FeaturesHero />
      <FeaturesSubnav />
      <InboxFeatureSection />
      <WidgetFeatureSection />
      <AiMcpFeatureSection />
      <ChannelsFeatureSection />
      <HelpCenterFeatureSection />
      <WorkflowsApiFeatureSection />
      <SecuritySelfHostSection />
      <FinalCtaBand />
    </>
  )
}
