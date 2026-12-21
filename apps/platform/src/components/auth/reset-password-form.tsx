import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import { passwordSchema } from '@subiza/shared'
import { ArrowRight, CheckCircle2, KeyRound, Loader2, ShieldAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
import { AuthAlert } from './auth-alert'
import { mapAuthErrorCodeToMessage } from './auth-error-messages'
import { AuthShell } from './auth-shell'
import { PasswordInput } from './password-input'

interface ResetPasswordValues {
  newPassword: string
  confirmPassword: string
}

export interface ResetPasswordFormProps {
  onSuccess: () => void
  onRequestNewLink: () => void
}

export function ResetPasswordForm({ onSuccess, onRequestNewLink }: ResetPasswordFormProps) {
  const { t } = useLingui()
  const [serverError, setServerError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isComplete, setIsComplete] = useState(false)

  const { token, urlError } = useMemo(() => {
    if (typeof window === 'undefined') {
      return { token: null, urlError: null }
    }
    const params = new URLSearchParams(window.location.search)
    return {
      token: params.get('token')?.trim() || null,
      urlError: params.get('error')?.trim() || null
    }
  }, [])

  const schema = useMemo(
    () =>
      z
        .object({
          newPassword: passwordSchema,
          confirmPassword: z.string().min(1, t`Confirm your new password`)
        })
        .refine((values) => values.newPassword === values.confirmPassword, {
          message: t`Passwords do not match`,
          path: ['confirmPassword']
        }),
    [t]
  )

  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(schema),
    defaultValues: { newPassword: '', confirmPassword: '' }
  })

  useEffect(() => {
    const subscription = form.watch(() => {
      setServerError(null)
    })
    return () => subscription.unsubscribe()
  }, [form])

  const newPasswordValue = form.watch('newPassword')

  if (isComplete) {
    return (
      <AuthShell
        align="center"
        title={t`Password updated`}
        description={t`Your password has been reset. You can now sign in with your new password.`}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-success/30 bg-success-subtle text-success">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <Button type="button" size="lg" className="h-10 w-full rounded-lg" onClick={onSuccess}>
          <span>
            <Trans>Sign in</Trans>
          </span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </AuthShell>
    )
  }

  if (urlError || !token) {
    const mapped = urlError ? mapAuthErrorCodeToMessage(urlError) : null
    const description = mapped
      ? typeof mapped === 'string'
        ? mapped
        : t(mapped)
      : t`This password reset link is missing or has expired. Request a fresh link to continue.`

    return (
      <AuthShell
        align="center"
        title={t`Reset link invalid`}
        description={description}
        headerIcon={
          <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-destructive/30 bg-destructive-subtle text-destructive">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
        }
      >
        <div className="space-y-2.5">
          <Button
            type="button"
            size="lg"
            className="h-10 w-full rounded-lg"
            onClick={onRequestNewLink}
          >
            <span>
              <Trans>Request a new reset link</Trans>
            </span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-10 w-full rounded-lg"
            onClick={onSuccess}
          >
            <Trans>Back to Sign In</Trans>
          </Button>
        </div>
      </AuthShell>
    )
  }

  async function handleSubmit(values: ResetPasswordValues) {
    if (!token) return
    setServerError(null)
    setIsSubmitting(true)
    try {
      const result = await authClient.resetPassword({
        newPassword: values.newPassword,
        token
      })
      if (result.error) {
        const message = result.error.message ?? t`Could not reset password.`
        setServerError(message)
        toast.error(t`Password reset failed`, message)
        return
      }
      setIsComplete(true)
      toast.success(t`Password updated`, t`Sign in with your new password.`)
    } catch {
      const message = t`Unable to reset password right now. Please try again.`
      setServerError(message)
      toast.error(t`Connection failed`, message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthShell
      title={t`Choose a new password`}
      description={t`Pick a strong password with at least 10 characters.`}
      headerIcon={
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
        </div>
      }
    >
      <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="reset-new-password">
            <Trans>New Password</Trans>
          </Label>
          <PasswordInput
            id="reset-new-password"
            autoComplete="new-password"
            autoFocus
            placeholder="••••••••••••"
            showStrength
            strengthValue={newPasswordValue}
            {...form.register('newPassword')}
          />
          {form.formState.errors.newPassword && (
            <p className="text-xs text-destructive">{form.formState.errors.newPassword.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reset-confirm-password">
            <Trans>Confirm Password</Trans>
          </Label>
          <PasswordInput
            id="reset-confirm-password"
            autoComplete="new-password"
            placeholder="••••••••••••"
            {...form.register('confirmPassword')}
          />
          {form.formState.errors.confirmPassword && (
            <p className="text-xs text-destructive">
              {form.formState.errors.confirmPassword.message}
            </p>
          )}
        </div>

        {serverError && <AuthAlert tone="error" message={serverError} />}

        <Button type="submit" size="lg" className="h-10 w-full rounded-lg" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>
                <Trans>Updating password...</Trans>
              </span>
            </>
          ) : (
            <>
              <span>
                <Trans>Update password</Trans>
              </span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  )
}
