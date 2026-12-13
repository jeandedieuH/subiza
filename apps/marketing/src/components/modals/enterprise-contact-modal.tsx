import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2, Mail, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'
import { type EnterpriseInterest, useModalStore } from '@/stores/modal-store'

const TEAM_SIZE_OPTIONS = ['1–10', '11–50', '51–200', '200+'] as const
const INTEREST_OPTIONS: ReadonlyArray<EnterpriseInterest> = [
  'Subiza Cloud Enterprise',
  'Self-Hosted /ee License',
  'Migration from Intercom/Zendesk'
]

const contactSchema = z.object({
  fullName: z.string().trim().min(2, 'Please enter your full name'),
  workEmail: z.string().trim().email('Please enter a valid work email'),
  company: z.string().trim().min(2, 'Please enter your company name'),
  teamSize: z.enum(TEAM_SIZE_OPTIONS),
  interest: z.enum([
    'Subiza Cloud Enterprise',
    'Self-Hosted /ee License',
    'Migration from Intercom/Zendesk'
  ]),
  notes: z.string().trim().max(1000, 'Notes must be 1,000 characters or fewer')
})

type ContactFormValues = z.infer<typeof contactSchema>

function buildMailtoHref(values: ContactFormValues): string {
  const subject = `[Subiza Inquiry] ${values.interest} — ${values.company}`
  const body = [
    `Name: ${values.fullName}`,
    `Work Email: ${values.workEmail}`,
    `Company: ${values.company}`,
    `Team Size: ${values.teamSize}`,
    `Interest: ${values.interest}`,
    values.notes ? `\nNotes:\n${values.notes}` : ''
  ].join('\n')

  return `mailto:sales@subiza.xyz?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function EnterpriseContactModal() {
  const isOpen = useModalStore((state) => state.isOpen)
  const defaultInterest = useModalStore((state) => state.defaultInterest)
  const sourceContext = useModalStore((state) => state.sourceContext)
  const closeContactModal = useModalStore((state) => state.closeContactModal)

  const [submittedValues, setSubmittedValues] = useState<ContactFormValues | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  const form = useForm<ContactFormValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      fullName: '',
      workEmail: '',
      company: '',
      teamSize: '11–50',
      interest: defaultInterest,
      notes: ''
    }
  })

  useEffect(() => {
    if (!isOpen) return
    form.setValue('interest', defaultInterest)
    setSubmitError(null)
  }, [isOpen, defaultInterest, form])

  function handleOpenChange(open: boolean) {
    if (!open) {
      closeContactModal()
      setSubmittedValues(null)
      setSubmitError(null)
      form.reset({
        fullName: '',
        workEmail: '',
        company: '',
        teamSize: '11–50',
        interest: defaultInterest,
        notes: ''
      })
    }
  }

  async function onSubmit(values: ContactFormValues) {
    setSubmitError(null)

    if (siteConfig.contactWebhookUrl) {
      try {
        const response = await fetch(siteConfig.contactWebhookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...values,
            source: sourceContext ?? 'marketing-modal',
            submittedAt: new Date().toISOString()
          })
        })
        if (!response.ok) {
          setSubmitError('Could not deliver via webhook right now. You can send via email below.')
        }
      } catch {
        setSubmitError('Network error sending request. You can still use the email fallback below.')
      }
    }

    setSubmittedValues(values)
  }

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-w-lg"
        onOpenAutoFocus={() => {
          restoreFocusRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          restoreFocusRef.current?.focus()
          restoreFocusRef.current = null
        }}
      >
        {submittedValues ? (
          <div className="py-2">
            <Badge tone="success" className="mb-3">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Request Ready
            </Badge>
            <DialogHeader>
              <DialogTitle>Thanks, {submittedValues.fullName}</DialogTitle>
              <DialogDescription>
                We prepared your{' '}
                {submittedValues.interest === 'Self-Hosted /ee License'
                  ? 'self-hosted Enterprise'
                  : submittedValues.interest}{' '}
                inquiry for{' '}
                <span className="font-medium text-foreground">{submittedValues.company}</span> (
                {submittedValues.teamSize} seats).
                {siteConfig.contactWebhookUrl && !submitError
                  ? ' Your request was delivered to our team. We will review the details you sent.'
                  : ' Nothing has been sent yet. Open your email client below to send the pre-filled brief.'}
              </DialogDescription>
            </DialogHeader>

            {submitError ? (
              <p className="mt-3 rounded-lg border border-warning/30 bg-warning-subtle px-3 py-2 text-xs text-warning">
                {submitError}
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {siteConfig.contactWebhookUrl && !submitError ? null : (
                <a
                  href={buildMailtoHref(submittedValues)}
                  className={cn(buttonVariants({ variant: 'primary', size: 'md' }))}
                >
                  <Mail className="h-4 w-4" />
                  Send via Email Client
                </a>
              )}
              <Button variant="secondary" size="md" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Talk to our team</DialogTitle>
              <DialogDescription>
                Discuss Cloud Enterprise, self-hosted Enterprise, access control, or migration
                planning.{' '}
                {siteConfig.contactWebhookUrl
                  ? 'We’ll send the details to our team.'
                  : 'We’ll prepare a message for you to send from your email app.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={form.handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="contact-fullName">Full name</Label>
                  <Input
                    id="contact-fullName"
                    placeholder="Maya Lin"
                    aria-invalid={Boolean(form.formState.errors.fullName)}
                    aria-describedby={
                      form.formState.errors.fullName ? 'contact-fullName-error' : undefined
                    }
                    {...form.register('fullName')}
                  />
                  {form.formState.errors.fullName ? (
                    <p id="contact-fullName-error" className="text-xs text-destructive">
                      {form.formState.errors.fullName.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact-workEmail">Work email</Label>
                  <Input
                    id="contact-workEmail"
                    type="email"
                    placeholder="maya@acme.dev"
                    aria-invalid={Boolean(form.formState.errors.workEmail)}
                    aria-describedby={
                      form.formState.errors.workEmail ? 'contact-workEmail-error' : undefined
                    }
                    {...form.register('workEmail')}
                  />
                  {form.formState.errors.workEmail ? (
                    <p id="contact-workEmail-error" className="text-xs text-destructive">
                      {form.formState.errors.workEmail.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="contact-company">Company</Label>
                  <Input
                    id="contact-company"
                    placeholder="Acme Cloud Inc."
                    aria-invalid={Boolean(form.formState.errors.company)}
                    aria-describedby={
                      form.formState.errors.company ? 'contact-company-error' : undefined
                    }
                    {...form.register('company')}
                  />
                  {form.formState.errors.company ? (
                    <p id="contact-company-error" className="text-xs text-destructive">
                      {form.formState.errors.company.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact-teamSize">Support &amp; product seats</Label>
                  <Select id="contact-teamSize" {...form.register('teamSize')}>
                    {TEAM_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size} seats
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact-interest">Deployment &amp; licensing interest</Label>
                <Select id="contact-interest" {...form.register('interest')}>
                  {INTEREST_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option === 'Self-Hosted /ee License' ? 'Self-hosted Enterprise' : option}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="contact-notes">Architecture or migration notes (optional)</Label>
                <Textarea
                  id="contact-notes"
                  placeholder="Tell us about your current helpdesk, monthly ticket volume, or SSO/compliance requirements..."
                  {...form.register('notes')}
                />
                {form.formState.errors.notes ? (
                  <p className="text-xs text-destructive">{form.formState.errors.notes.message}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={form.formState.isSubmitting}>
                  <Send className="h-3.5 w-3.5" />
                  {form.formState.isSubmitting
                    ? 'Submitting...'
                    : siteConfig.contactWebhookUrl
                      ? 'Send inquiry'
                      : 'Prepare email'}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
