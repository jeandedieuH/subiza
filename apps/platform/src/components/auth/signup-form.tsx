import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import { type InstanceInfo, type SignupInput, signupSchema } from '@subiza/shared'
import { ArrowRight, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
import { AuthAlert } from './auth-alert'
import { buildAuthCallbackUrl } from './auth-redirect'
import { AuthShell } from './auth-shell'
import type { AuthStep } from './auth-step-indicator'
import { PasswordInput } from './password-input'
import { SocialLoginButtons } from './social-login-buttons'
import { VerifyEmailNotice } from './verify-email-notice'

export interface SignupFormProps {
  instanceInfo: InstanceInfo
  initialError?: string | undefined
  onSignedUp: () => void
  onSwitchToLogin: () => void
}

export function SignupForm({
  instanceInfo,
  initialError,
  onSignedUp,
  onSwitchToLogin
}: SignupFormProps) {
  const { t } = useLingui()
  const [serverError, setServerError] = useState<string | null>(initialError ?? null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null)
  const [selectedPlan] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    const fromUrl = new URLSearchParams(window.location.search).get('plan')?.toLowerCase()
    if (fromUrl && ['free', 'starter', 'growth', 'scale'].includes(fromUrl)) {
      window.sessionStorage.setItem('subiza_pending_plan', fromUrl)
      return fromUrl
    }
    const stored = window.sessionStorage.getItem('subiza_pending_plan')
    return stored && ['free', 'starter', 'growth', 'scale'].includes(stored) ? stored : null
  })

  const callbackURL =
    typeof window !== 'undefined'
      ? buildAuthCallbackUrl({ origin: window.location.origin, selectedPlan })
      : undefined

  const form = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: '', email: '', password: '' }
  })

  useEffect(() => {
    const subscription = form.watch(() => {
      setServerError(null)
    })
    return () => subscription.unsubscribe()
  }, [form])

  useEffect(() => {
    if (initialError) {
      setServerError(initialError)
    }
  }, [initialError])

  if (pendingVerifyEmail) {
    return (
      <VerifyEmailNotice
        email={pendingVerifyEmail}
        callbackURL={callbackURL}
        onVerified={onSignedUp}
        onBackToLogin={onSwitchToLogin}
      />
    )
  }

  async function handleSubmit(values: SignupInput) {
    setServerError(null)
    setIsSubmitting(true)
    try {
      const resolvedCallbackUrl = buildAuthCallbackUrl({
        origin: window.location.origin,
        selectedPlan
      })
      const result = await authClient.signUp.email({
        name: values.name,
        email: values.email,
        password: values.password,
        callbackURL: resolvedCallbackUrl
      })
      if (result.error) {
        const message = result.error.message ?? t`Could not create account`
        setServerError(message)
        toast.error(t`Could not create account`, message)
        return
      }

      if (instanceInfo.emailVerificationRequired) {
        toast.success(t`Account created`, t`We sent a verification link to ${values.email}.`)
        setPendingVerifyEmail(values.email)
        return
      }

      toast.success(t`Account created`, t`Next: name your workspace.`)
      onSignedUp()
    } catch {
      const message = t`Unable to create account. Check server connectivity.`
      setServerError(message)
      toast.error(t`Connection failed`, message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const passwordValue = form.watch('password')
  const accountStepLabel = t({
    message: 'Account',
    comment: 'Signup onboarding progress step label'
  })
  const workspaceStepLabel = t({
    message: 'Workspace',
    comment: 'Signup onboarding progress step label'
  })
  const steps: AuthStep[] = instanceInfo.emailVerificationRequired
    ? [
        { label: accountStepLabel, status: 'current' },
        { label: t`Verify email`, status: 'upcoming' },
        { label: workspaceStepLabel, status: 'upcoming' }
      ]
    : [
        { label: accountStepLabel, status: 'current' },
        { label: workspaceStepLabel, status: 'upcoming' }
      ]

  const nextStepHint = instanceInfo.emailVerificationRequired
    ? t`Next: We'll send a verification link to your email before creating your workspace.`
    : t`Next: You'll create your workspace and optionally invite teammates.`

  return (
    <AuthShell
      title={t`Create your account`}
      description={
        selectedPlan
          ? t`Start your Subiza ${selectedPlan} workspace in seconds.`
          : t`Start your Subiza support workspace in seconds.`
      }
      steps={steps}
      nextStepHint={nextStepHint}
      topAction={
        <Button type="button" variant="ghost" size="sm" onClick={onSwitchToLogin}>
          <Trans>Sign in</Trans>
        </Button>
      }
      footer={
        <p>
          <Trans>
            Already have an account?{' '}
            <button
              type="button"
              onClick={onSwitchToLogin}
              className="font-medium text-primary-text transition-colors hover:underline cursor-pointer"
            >
              Sign in
            </button>
          </Trans>
        </p>
      }
    >
      <div className="space-y-5">
        {instanceInfo.socialProviders.length > 0 && (
          <>
            <SocialLoginButtons
              providers={instanceInfo.socialProviders}
              callbackURL={callbackURL}
              onError={(msg) => setServerError(msg)}
            />
            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-border/80" />
              <span className="mx-3 shrink font-mono type-caption uppercase tracking-wider text-subtle-foreground">
                <Trans comment="Divider between social login buttons and email/password form">
                  or
                </Trans>
              </span>
              <div className="flex-grow border-t border-border/80" />
            </div>
          </>
        )}

        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="signup-name">
              <Trans>Full Name</Trans>
            </Label>
            <Input
              id="signup-name"
              autoComplete="name"
              autoFocus
              placeholder="Ada Lovelace"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="signup-email">
              <Trans>Work Email</Trans>
            </Label>
            <Input
              id="signup-email"
              type="email"
              autoComplete="email"
              placeholder="ada@acme.dev"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              {...form.register('email')}
            />
            {form.formState.errors.email && (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="signup-password">
              <Trans>Password</Trans>
            </Label>
            <PasswordInput
              id="signup-password"
              autoComplete="new-password"
              placeholder="••••••••••••"
              showStrength
              strengthValue={passwordValue}
              {...form.register('password')}
            />
            {form.formState.errors.password && (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            )}
          </div>

          {serverError && <AuthAlert tone="error" message={serverError} />}

          <Button
            type="submit"
            size="lg"
            className="h-10 w-full rounded-lg"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  <Trans>Creating account...</Trans>
                </span>
              </>
            ) : (
              <>
                <span>
                  <Trans>Create Account</Trans>
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
