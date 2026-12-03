import { zodResolver } from '@hookform/resolvers/zod'
import type { InstanceInfo } from '@subiza/shared'
import { ArrowRight, Loader2, Mail } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth-client'
import { AuthAlert } from './auth-alert'
import { AuthShell } from './auth-shell'
import { PasswordInput } from './password-input'
import { SocialLoginButtons } from './social-login-buttons'

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required')
})

type LoginValues = z.infer<typeof loginSchema>

export interface LoginFormProps {
  instanceInfo?: InstanceInfo | undefined
  onSuccess: () => void
  onSwitchToSignup?: (() => void) | undefined
}

export function LoginForm({ instanceInfo, onSuccess, onSwitchToSignup }: LoginFormProps) {
  const [serverError, setServerError] = useState<string | null>(null)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' }
  })

  async function handleSubmit(values: LoginValues) {
    setServerError(null)
    setUnverifiedEmail(null)
    setResendMessage(null)
    setIsSubmitting(true)
    try {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password
      })
      if (result.error) {
        const message = result.error.message ?? 'Invalid credentials'
        setServerError(message)
        if (result.error.status === 403 || message.toLowerCase().includes('verif')) {
          setUnverifiedEmail(values.email)
        }
        return
      }
      onSuccess()
    } catch {
      setServerError('Unable to sign in. Check server connectivity.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleResendVerification() {
    if (!unverifiedEmail) return
    setResendMessage(null)
    const res = await authClient.sendVerificationEmail({
      email: unverifiedEmail,
      callbackURL: window.location.origin
    })
    if (res.error) {
      setServerError(res.error.message ?? 'Could not resend verification email')
      return
    }
    setResendMessage('Verification email sent. Check your inbox.')
  }

  const socialProviders = instanceInfo?.socialProviders ?? []

  return (
    <AuthShell
      variant="login"
      deploymentMode={instanceInfo?.mode}
      title="Welcome back"
      description="Sign in to access your support queues and team workspace."
      footer={
        instanceInfo?.signupEnabled && onSwitchToSignup ? (
          <p>
            New to Subiza?{' '}
            <button
              type="button"
              onClick={onSwitchToSignup}
              className="font-medium text-primary-text transition-colors hover:underline cursor-pointer"
            >
              Create an account
            </button>
          </p>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {socialProviders.length > 0 && (
          <>
            <SocialLoginButtons
              providers={socialProviders}
              onError={(msg) => setServerError(msg)}
            />
            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-border/80" />
              <span className="mx-3 shrink font-mono type-caption uppercase tracking-wider text-subtle-foreground">
                or continue with email
              </span>
              <div className="flex-grow border-t border-border/80" />
            </div>
          </>
        )}

        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="login-email">Email</Label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
                aria-hidden="true"
              />
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                autoFocus
                placeholder="ada@acme.dev"
                className="h-10 rounded-lg pl-9"
                {...form.register('email')}
              />
            </div>
            {form.formState.errors.email && (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="login-password">Password</Label>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="h-10 rounded-lg"
              {...form.register('password')}
            />
            {form.formState.errors.password && (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            )}
          </div>

          {serverError && (
            <AuthAlert
              tone="error"
              message={serverError}
              action={
                unverifiedEmail ? (
                  <button
                    type="button"
                    onClick={() => void handleResendVerification()}
                    className="font-medium underline underline-offset-2 cursor-pointer"
                  >
                    Resend verification email
                  </button>
                ) : undefined
              }
            />
          )}

          {resendMessage && <AuthAlert tone="success" message={resendMessage} />}

          <Button
            type="submit"
            size="lg"
            className="h-10 w-full rounded-lg"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <span>Sign In</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
