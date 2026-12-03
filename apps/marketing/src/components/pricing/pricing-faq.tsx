import { SectionShell } from '@/components/layout/section-shell'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion'
import { PRICING_FAQS } from '@/content/pricing'

export function PricingFaq() {
  const defaultFaqId = PRICING_FAQS[0]?.id

  return (
    <SectionShell
      withTopBorder
      align="center"
      eyebrow="FREQUENT QUESTIONS"
      title="Pricing, BYOK, and licensing clarity."
    >
      <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-card px-6 py-2 shadow-sm sm:px-8">
        <Accordion
          type="single"
          collapsible
          {...(defaultFaqId ? { defaultValue: defaultFaqId } : {})}
        >
          {PRICING_FAQS.map((item) => (
            <AccordionItem key={item.id} value={item.id}>
              <AccordionTrigger>{item.question}</AccordionTrigger>
              <AccordionContent>{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </SectionShell>
  )
}
