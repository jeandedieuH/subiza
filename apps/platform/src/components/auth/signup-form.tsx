import { zodResolver } from '@hookform/resolvers/zod'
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
import { AuthShell } from './auth-shell'
import type { AuthStep } from './auth-step-indicator'
import { PasswordInput } from './password-input'
import { SocialLoginButtons } from './social-login-buttons'
import { VerifyEmailNotice } from './verify-email-notice'

export interface SignupFormProps {
  instanceInfo: InstanceInfo
  onSignedUp: () => void
  onSwitchToLogin: () => void
}

export function SignupForm({ instanceInfo, onSignedUp, onSwitchToLogin }: SignupFormProps) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null)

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

  if (pendingVerifyEmail) {
    return <VerifyEmailNotice email={pendingVerifyEmail} onBackToLogin={onSwitchToLogin} />
  }

  async function handleSubmit(values: SignupInput) {
    setServerError(null)
    setIsSubmitting(true)
    try {
      const result = await authClient.signUp.email({
        name: values.name,
        email: values.email,
        password: values.password,
        callbackURL: window.location.origin
      })
      if (result.error) {
        const message = result.error.message ?? 'Could not create account'
        setServerError(message)
        toast.error('Could not create account', message)
        return
      }

      if (instanceInfo.emailVerificationRequired) {
        toast.success('Account created', `We sent a verification link to ${values.email}.`)
        setPendingVerifyEmail(values.email)
        return
      }

      toast.success('Account created', 'Next: name your workspace.')
      onSignedUp()
    } catch {
      const message = 'Unable to create account. Check server connectivity.'
      setServerError(message)
      toast.error('Connection failed', message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const passwordValue = form.watch('password')
  const steps: AuthStep[] = instanceInfo.emailVerificationRequired
    ? [
        { label: 'Account', status: 'current' },
        { label: 'Verify email', status: 'upcoming' },
        { label: 'Workspace', status: 'upcoming' }
      ]
    : [
        { label: 'Account', status: 'current' },
        { label: 'Workspace', status: 'upcoming' }
      ]

  const nextStepHint = instanceInfo.emailVerificationRequired
    ? "Next: We'll send a verification link to your email before creating your workspace."
    : "Next: You'll create your workspace and optionally invite teammates."

  return (
    <AuthShell
      title="Create your account"
      description="Start your Subiza support workspace in seconds."
      steps={steps}
      nextStepHint={nextStepHint}
      topAction={
        <Button type="button" variant="ghost" size="sm" onClick={onSwitchToLogin}>
          Sign in
        </Button>
      }
      footer={
        <p>
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-medium text-primary-text transition-colors hover:underline cursor-pointer"
          >
            Sign in
          </button>
        </p>
      }
    >
      <div className="space-y-5">
        {instanceInfo.socialProviders.length > 0 && (
          <>
            <SocialLoginButtons
              providers={instanceInfo.socialProviders}
              onError={(msg) => setServerError(msg)}
            />
            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-border/80" />
              <span className="mx-3 shrink font-mono type-caption uppercase tracking-wider text-subtle-foreground">
                or
              </span>
              <div className="flex-grow border-t border-border/80" />
            </div>
          </>
        )}

        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="signup-name">Full Name</Label>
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
            <Label htmlFor="signup-email">Work Email</Label>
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
            <Label htmlFor="signup-password">Password</Label>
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
                <span>Creating account...</span>
              </>
            ) : (
              <>
                <span>Create Account</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
