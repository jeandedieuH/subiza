import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { SavingsCalculator } from '@/components/demos/savings-calculator'
import { FinalCtaBand } from '@/components/landing/final-cta-band'
import { CloudVsSelfHostStrip } from '@/components/pricing/cloud-vs-selfhost-strip'
import { ComparisonMatrix } from '@/components/pricing/comparison-matrix'
import { PricingCards } from '@/components/pricing/pricing-cards'
import { PricingFaq } from '@/components/pricing/pricing-faq'
import { PricingHero } from '@/components/pricing/pricing-hero'
import { PRICING_FAQS } from '@/content/pricing'
import { buildPageHead } from '@/lib/seo'

export const Route = createFileRoute('/pricing')({
  head: () =>
    buildPageHead({
      title: 'Pricing — Subiza Cloud & Apache-2.0 Self-Hosted',
      description:
        'Flat workspace pricing with unlimited seats and $0 BYOK AI markup. Start on the free manual live-chat tier of Subiza Cloud ($0 Free, $39 Growth, $129 Scale) or self-host the Apache-2.0 core free forever.',
      path: '/pricing',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: PRICING_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer
          }
        }))
      }
    }),
  component: PricingPage
})

function PricingPage() {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly')

  return (
    <>
      <PricingHero billingCycle={billingCycle} onBillingCycleChange={setBillingCycle} />
      <PricingCards billingCycle={billingCycle} />
      <SavingsCalculator />
      <ComparisonMatrix />
      <CloudVsSelfHostStrip />
      <PricingFaq />
      <FinalCtaBand />
    </>
  )
}
