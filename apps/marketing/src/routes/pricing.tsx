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
      title: 'Pricing — Subiza Cloud, self-hosted, and Enterprise',
      description:
        'Compare Cloud Free, Starter, Growth, Scale, Enterprise, and the Apache-2.0 self-hosted core. Paid Cloud plans use flat workspace pricing rather than per-seat charges.',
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
