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
      title: 'Features — Subiza Customer Support Platform',
      description:
        'Keyboard-first 3-pane inbox, < 15 KB Shadow DOM widget, zero-markup BYOK AI + Hybrid RAG, MCP tool approvals, dual-mode Email, Slack Connect, Linear, SSR Help Center, and YAML GitOps.',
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
