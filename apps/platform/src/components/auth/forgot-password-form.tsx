import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import { emailAddressSchema } from '@subiza/shared'
import { ArrowLeft, ArrowRight, Loader2, MailCheck, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
import { AuthAlert } from './auth-alert'
import { AuthShell } from './auth-shell'

interface ForgotPasswordValues {
  email: string
}

export interface ForgotPasswordFormProps {
  initialEmail?: string | undefined
  onBackToLogin: () => void
}

export function ForgotPasswordForm({ initialEmail, onBackToLogin }: ForgotPasswordFormProps) {
  const { t } = useLingui()
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const schema = useMemo(
    () =>
      z.object({
        email: emailAddressSchema
      }),
    []
  )

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: initialEmail ?? '' }
  })

  useEffect(() => {
    const subscription = form.watch(() => {
      setServerError(null)
    })
    return () => subscription.unsubscribe()
  }, [form])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => prev - 1)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [resendCooldown])

  async function requestReset(email: string): Promise<boolean> {
    setServerError(null)
    setResendMessage(null)
    setIsSubmitting(true)
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`
      })
      if (result.error) {
        const message = result.error.message ?? t`Could not send password reset email.`
        setServerError(message)
        toast.error(t`Could not send reset email`, message)
        return false
      }
      setResendCooldown(30)
      return true
    } catch {
      const message = t`Unable to reach the server. Please try again.`
      setServerError(message)
      toast.error(t`Connection failed`, message)
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleSubmit(values: ForgotPasswordValues) {
    const ok = await requestReset(values.email)
    if (ok) {
      setSubmittedEmail(values.email)
      toast.success(
        t`Reset link sent`,
        t`If an account exists for ${values.email}, check your inbox.`
      )
    }
  }

  async function handleResend() {
    if (!submittedEmail || resendCooldown > 0) return
    const ok = await requestReset(submittedEmail)
    if (ok) {
      setResendMessage(t`We sent another reset link if an account exists for that email.`)
    }
  }

  if (submittedEmail) {
    return (
      <AuthShell
        align="center"
        title={t`Check your inbox`}
        description={t`If an account exists for this email, we sent a link to reset your password.`}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
            <MailCheck className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5 text-center font-mono text-xs text-foreground">
            {submittedEmail}
          </div>

          {resendMessage && <AuthAlert tone="success" message={resendMessage} />}
          {serverError && <AuthAlert tone="error" message={serverError} />}

          <div className="space-y-2.5 pt-1">
            <Button
              type="button"
              variant="secondary"
              className="h-10 w-full rounded-lg bg-card/80"
              disabled={isSubmitting || resendCooldown > 0}
              onClick={() => void handleResend()}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    <Trans>Sending...</Trans>
                  </span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {resendCooldown > 0 ? t`Resend in ${resendCooldown}s` : t`Resend link`}
                  </span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="h-10 w-full rounded-lg"
              onClick={onBackToLogin}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>
                <Trans>Back to Sign In</Trans>
              </span>
            </Button>
          </div>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title={t`Reset your password`}
      description={t`Enter the email linked to your account and we'll send you a reset link.`}
      topAction={
        <Button type="button" variant="ghost" size="sm" onClick={onBackToLogin}>
          <Trans>Sign in</Trans>
        </Button>
      }
    >
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="forgot-password-email">
            <Trans>Email</Trans>
          </Label>
          <Input
            id="forgot-password-email"
            type="email"
            autoComplete="email"
            autoFocus
            placeholder="ada@acme.dev"
            className="h-10 rounded-lg bg-card/80 px-3.5"
            {...form.register('email')}
          />
          {form.formState.errors.email && (
            <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>

        {serverError && <AuthAlert tone="error" message={serverError} />}

        <Button type="submit" size="lg" className="h-10 w-full rounded-lg" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans>Sending link...</Trans>
              </span>
            </>
          ) : (
            <>
              <span>
                <Trans>Send reset link</Trans>
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          className="h-10 w-full rounded-lg"
          onClick={onBackToLogin}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>
            <Trans>Back to Sign In</Trans>
          </span>
        </Button>
      </form>
    </AuthShell>
  )
}
