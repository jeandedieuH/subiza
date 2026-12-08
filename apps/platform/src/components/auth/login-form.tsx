import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import type { InstanceInfo, SsoDiscoverResponseDto } from '@subiza/shared'
import { ArrowRight, Info, Loader2, Lock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { buildApiUrl } from '@/lib/api'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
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
  notice?: string | undefined
  onSuccess: () => void
  onSwitchToSignup?: (() => void) | undefined
}

export function LoginForm({ instanceInfo, notice, onSuccess, onSwitchToSignup }: LoginFormProps) {
  const { t } = useLingui()
  const [serverError, setServerError] = useState<string | null>(null)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [useBackupCode, setUseBackupCode] = useState(false)
  const [ssoMode, setSsoMode] = useState(false)
  const [ssoEmail, setSsoEmail] = useState('')

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' }
  })

  // Clear stale server errors as soon as the user edits either field.
  useEffect(() => {
    const subscription = form.watch(() => {
      setServerError(null)
    })
    return () => subscription.unsubscribe()
  }, [form])

  // Countdown prevents repeated clicks against the auth email rate limit.
  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => prev - 1)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [resendCooldown])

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
          toast.warning('Verify your email first', 'Check your inbox or resend the link below.')
        } else {
          toast.error('Could not sign in', message)
        }
        return
      }
      const responseData = result.data as { twoFactorRedirect?: boolean } | null
      if (responseData?.twoFactorRedirect) {
        setNeedsTwoFactor(true)
        return
      }
      toast.success('Welcome back', 'Opening your workspace...')
      onSuccess()
    } catch {
      const message = 'Unable to sign in. Check server connectivity.'
      setServerError(message)
      toast.error('Connection failed', message)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleResendVerification() {
    if (!unverifiedEmail || resendCooldown > 0) return
    setResendMessage(null)
    const res = await authClient.sendVerificationEmail({
      email: unverifiedEmail,
      callbackURL: window.location.origin
    })
    if (res.error) {
      const msg = res.error.message ?? 'Could not resend verification email'
      setServerError(msg)
      toast.error('Could not resend email', msg)
      return
    }
    setResendCooldown(30)
    setResendMessage('Verification email sent. Open the link in your inbox, then sign in.')
    toast.success('Verification email sent', 'Open the link in your inbox, then sign in.')
  }

  async function handleVerifyTwoFactor(e: React.FormEvent) {
    e.preventDefault()
    const code = twoFactorCode.trim()
    if (!code) return
    setServerError(null)
    setIsSubmitting(true)
    try {
      const res = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({ code })
        : await authClient.twoFactor.verifyTotp({ code })
      if (res.error) {
        const message = res.error.message ?? 'Invalid verification code'
        setServerError(message)
        toast.error('Verification failed', message)
        return
      }
      toast.success('Verified', 'Opening your workspace...')
      onSuccess()
    } catch {
      setServerError('Unable to verify two-factor code.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleSsoDiscover(e: React.FormEvent) {
    e.preventDefault()
    const email = ssoEmail.trim()
    if (!email) return
    setServerError(null)
    setIsSubmitting(true)
    try {
      const res = await fetch(buildApiUrl('/api/v1/auth/sso/discover'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      })
      if (res.status === 404) {
        setServerError(t`Enterprise SSO is not enabled on this server.`)
        return
      }
      if (!res.ok) {
        setServerError(t`Could not verify SSO domain.`)
        return
      }
      const data = (await res.json()) as SsoDiscoverResponseDto
      if (!data.ssoEnabled || !data.authorizeUrl) {
        setServerError(t`No active SSO provider is configured for that email domain.`)
        return
      }
      window.location.href = data.authorizeUrl
    } catch {
      setServerError(t`Unable to reach SSO discovery endpoint.`)
    } finally {
      setIsSubmitting(false)
    }
  }

  const socialProviders = instanceInfo?.socialProviders ?? []

  if (ssoMode) {
    return (
      <AuthShell
        title={t`Continue with SSO`}
        description={t`Enter your work email to discover your organization's SAML or OIDC provider.`}
      >
        <form onSubmit={(e) => void handleSsoDiscover(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sso-email">
              <Trans>Work email</Trans>
            </Label>
            <Input
              id="sso-email"
              type="email"
              autoFocus
              value={ssoEmail}
              onChange={(e) => setSsoEmail(e.target.value)}
              placeholder="ada@acme.com"
              className="h-10 rounded-lg bg-card/80 px-3.5"
              required
            />
          </div>

          {serverError ? <AuthAlert tone="error" message={serverError} /> : null}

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
                  <Trans>Checking domain...</Trans>
                </span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>
                  <Trans>Continue with SSO</Trans>
                </span>
              </>
            )}
          </Button>

          <button
            type="button"
            onClick={() => {
              setSsoMode(false)
              setServerError(null)
            }}
            className="w-full cursor-pointer text-center text-xs text-muted-foreground hover:text-foreground"
          >
            <Trans>Back to email & password sign in</Trans>
          </button>
        </form>
      </AuthShell>
    )
  }

  if (needsTwoFactor) {
    return (
      <AuthShell
        title="Two-factor authentication"
        description={
          useBackupCode
            ? 'Enter one of your 10 recovery backup codes.'
            : 'Enter the 6-digit code from your authenticator app.'
        }
      >
        <form onSubmit={(e) => void handleVerifyTwoFactor(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="two-factor-code">
              {useBackupCode ? 'Backup Code' : 'Authenticator Code'}
            </Label>
            <Input
              id="two-factor-code"
              autoFocus
              inputMode={useBackupCode ? 'text' : 'numeric'}
              value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)}
              placeholder={useBackupCode ? 'xxxx-xxxx' : '123456'}
              className="h-10 rounded-lg bg-card/80 px-3.5 font-mono"
            />
          </div>

          {serverError ? <AuthAlert tone="error" message={serverError} /> : null}

          <Button
            type="submit"
            size="lg"
            className="h-10 w-full rounded-lg"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <span>Verify &amp; Sign in</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setUseBackupCode((prev) => !prev)
                setTwoFactorCode('')
                setServerError(null)
              }}
              className="cursor-pointer font-medium text-primary-text hover:underline"
            >
              {useBackupCode ? 'Use authenticator app instead' : 'Use a recovery backup code'}
            </button>
            <button
              type="button"
              onClick={() => {
                setNeedsTwoFactor(false)
                setTwoFactorCode('')
                setServerError(null)
              }}
              className="cursor-pointer text-muted-foreground hover:text-foreground"
            >
              Back to sign in
            </button>
          </div>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Sign in to Subiza"
      description="Enter your credentials to open your workspace."
      topAction={
        instanceInfo?.signupEnabled && onSwitchToSignup ? (
          <Button type="button" variant="ghost" size="sm" onClick={onSwitchToSignup}>
            Create account
          </Button>
        ) : undefined
      }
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
        {notice && (
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary-subtle px-3 py-2.5 text-xs leading-relaxed text-primary-text">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {socialProviders.length > 0 && (
          <>
            <SocialLoginButtons
              providers={socialProviders}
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
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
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

          <div className="space-y-1.5">
            <Label htmlFor="login-password">Password</Label>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              placeholder="••••••••••••"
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
                    disabled={resendCooldown > 0}
                    onClick={() => void handleResendVerification()}
                    className="font-medium underline underline-offset-2 disabled:opacity-60 cursor-pointer"
                  >
                    {resendCooldown > 0
                      ? `Resend available in ${resendCooldown}s`
                      : 'Resend verification email'}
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
                <span>
                  <Trans>Signing in...</Trans>
                </span>
              </>
            ) : (
              <>
                <span>
                  <Trans>Continue</Trans>
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="h-10 w-full rounded-lg"
            onClick={() => {
              setServerError(null)
              setSsoEmail(form.getValues('email'))
              setSsoMode(true)
            }}
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>
              <Trans>Continue with SSO</Trans>
            </span>
          </Button>
        </form>
      </div>
    </AuthShell>
  )
}
