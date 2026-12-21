import { zodResolver } from '@hookform/resolvers/zod'
import { Trans, useLingui } from '@lingui/react/macro'
import type { InstanceInfo, SsoDiscoverResponseDto } from '@subiza/shared'
import { ArrowRight, Info, Loader2, Lock, Mail, MailCheck, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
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

interface LoginValues {
  email: string
  password: string
}

export interface LoginFormProps {
  instanceInfo?: InstanceInfo | undefined
  notice?: string | undefined
  initialEmail?: string | undefined
  initialError?: string | undefined
  callbackURL?: string | undefined
  onSuccess: () => void
  onSwitchToSignup?: (() => void) | undefined
  onForgotPassword?: ((email: string) => void) | undefined
}

export function LoginForm({
  instanceInfo,
  notice,
  initialEmail,
  initialError,
  callbackURL,
  onSuccess,
  onSwitchToSignup,
  onForgotPassword
}: LoginFormProps) {
  const { t } = useLingui()
  const [serverError, setServerError] = useState<string | null>(initialError ?? null)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resendMessage, setResendMessage] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false)
  const [twoFactorCode, setTwoFactorCode] = useState('')
  const [useBackupCode, setUseBackupCode] = useState(false)
  const [ssoMode, setSsoMode] = useState(false)
  const [ssoEmail, setSsoEmail] = useState('')
  const [magicLinkMode, setMagicLinkMode] = useState(false)
  const [magicLinkEmail, setMagicLinkEmail] = useState('')
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null)
  const [magicLinkCooldown, setMagicLinkCooldown] = useState(0)

  const loginSchema = useMemo(
    () =>
      z.object({
        email: z.string().trim().email(t`Enter a valid email address`),
        password: z.string().min(1, t`Password is required`)
      }),
    [t]
  )

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: initialEmail ?? '', password: '' }
  })

  // Clear stale server errors as soon as the user edits either field.
  useEffect(() => {
    const subscription = form.watch(() => {
      setServerError(null)
    })
    return () => subscription.unsubscribe()
  }, [form])

  // Sync URL-delivered auth errors if props change after mount.
  useEffect(() => {
    if (initialError) {
      setServerError(initialError)
    }
  }, [initialError])

  // Countdown prevents repeated clicks against the auth email rate limit.
  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => prev - 1)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [resendCooldown])

  useEffect(() => {
    if (magicLinkCooldown <= 0) return
    const timer = window.setTimeout(() => {
      setMagicLinkCooldown((prev) => prev - 1)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [magicLinkCooldown])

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
        const message = result.error.message ?? t`Invalid credentials`
        setServerError(message)
        if (result.error.status === 403 || message.toLowerCase().includes('verif')) {
          setUnverifiedEmail(values.email)
          toast.warning(t`Verify your email first`, t`Check your inbox or resend the link below.`)
        } else {
          toast.error(t`Could not sign in`, message)
        }
        return
      }
      const responseData = result.data as { twoFactorRedirect?: boolean } | null
      if (responseData?.twoFactorRedirect) {
        setNeedsTwoFactor(true)
        return
      }
      toast.success(t`Welcome back`, t`Opening your workspace...`)
      onSuccess()
    } catch {
      const message = t`Unable to sign in. Check server connectivity.`
      setServerError(message)
      toast.error(t`Connection failed`, message)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleResendVerification() {
    if (!unverifiedEmail || resendCooldown > 0) return
    setResendMessage(null)
    const res = await authClient.sendVerificationEmail({
      email: unverifiedEmail,
      callbackURL: callbackURL ?? window.location.origin
    })
    if (res.error) {
      const errorMessage = res.error.message ?? t`Could not resend verification email`
      setServerError(errorMessage)
      toast.error(t`Could not resend email`, errorMessage)
      return
    }
    setResendCooldown(30)
    setResendMessage(t`Verification email sent. Open the link in your inbox, then sign in.`)
    toast.success(t`Verification email sent`, t`Open the link in your inbox, then sign in.`)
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
        const message = res.error.message ?? t`Invalid verification code`
        setServerError(message)
        toast.error(t`Verification failed`, message)
        return
      }
      toast.success(
        t({ message: 'Verified', comment: 'Toast title after successful 2FA verification' }),
        t`Opening your workspace...`
      )
      onSuccess()
    } catch {
      setServerError(t`Unable to verify two-factor code.`)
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

  async function sendMagicLink(email: string): Promise<boolean> {
    setServerError(null)
    setIsSubmitting(true)
    try {
      const res = await authClient.signIn.magicLink({
        email,
        callbackURL: callbackURL ?? window.location.origin
      })
      if (res.error) {
        const message = res.error.message ?? t`Could not send sign-in link.`
        setServerError(message)
        toast.error(t`Could not send sign-in link`, message)
        return false
      }
      setMagicLinkCooldown(30)
      return true
    } catch {
      const message = t`Unable to reach the server. Check server connectivity.`
      setServerError(message)
      toast.error(t`Connection failed`, message)
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleMagicLinkSubmit(e: React.FormEvent) {
    e.preventDefault()
    const email = magicLinkEmail.trim()
    if (!email) return
    const ok = await sendMagicLink(email)
    if (ok) {
      setMagicLinkSentTo(email)
      toast.success(t`Sign-in link sent`, t`Open the link sent to ${email} to continue.`)
    }
  }

  const socialProviders = instanceInfo?.socialProviders ?? []

  if (magicLinkMode) {
    if (magicLinkSentTo) {
      return (
        <AuthShell
          align="center"
          title={t`Check your inbox`}
          description={t`We sent a one-time sign-in link to your email address.`}
          headerIcon={
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
              <MailCheck className="h-5 w-5" aria-hidden="true" />
            </div>
          }
        >
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5 text-center font-mono text-xs text-foreground">
              {magicLinkSentTo}
            </div>

            {serverError ? <AuthAlert tone="error" message={serverError} /> : null}

            <div className="space-y-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="h-10 w-full rounded-lg bg-card/80"
                disabled={isSubmitting || magicLinkCooldown > 0}
                onClick={() => void sendMagicLink(magicLinkSentTo)}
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
                      {magicLinkCooldown > 0 ? t`Resend in ${magicLinkCooldown}s` : t`Resend link`}
                    </span>
                  </>
                )}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setMagicLinkMode(false)
                  setMagicLinkSentTo(null)
                  setServerError(null)
                }}
                className="w-full cursor-pointer text-center text-xs text-muted-foreground hover:text-foreground"
              >
                <Trans>Back to email & password sign in</Trans>
              </button>
            </div>
          </div>
        </AuthShell>
      )
    }

    return (
      <AuthShell
        title={t`Sign in with email link`}
        description={t`We'll email you a magic link for a password-free sign in.`}
      >
        <form onSubmit={(e) => void handleMagicLinkSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="magic-link-email">
              <Trans>Work email</Trans>
            </Label>
            <Input
              id="magic-link-email"
              type="email"
              autoFocus
              autoComplete="email"
              value={magicLinkEmail}
              onChange={(e) => {
                setMagicLinkEmail(e.target.value)
                setServerError(null)
              }}
              placeholder="ada@acme.dev"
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
                  <Trans>Sending link...</Trans>
                </span>
              </>
            ) : (
              <>
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>
                  <Trans>Send sign-in link</Trans>
                </span>
              </>
            )}
          </Button>

          <button
            type="button"
            onClick={() => {
              setMagicLinkMode(false)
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
        title={t`Two-factor authentication`}
        description={
          useBackupCode
            ? t`Enter one of your 10 recovery backup codes.`
            : t`Enter the 6-digit code from your authenticator app.`
        }
      >
        <form onSubmit={(e) => void handleVerifyTwoFactor(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="two-factor-code">
              {useBackupCode ? <Trans>Backup Code</Trans> : <Trans>Authenticator Code</Trans>}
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
                <span>
                  <Trans>Verifying...</Trans>
                </span>
              </>
            ) : (
              <>
                <span>
                  <Trans>Verify &amp; Sign in</Trans>
                </span>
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
              {useBackupCode ? (
                <Trans>Use authenticator app instead</Trans>
              ) : (
                <Trans>Use a recovery backup code</Trans>
              )}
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
              <Trans>Back to sign in</Trans>
            </button>
          </div>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title={t`Sign in to Subiza`}
      description={t`Enter your credentials to open your workspace.`}
      topAction={
        instanceInfo?.signupEnabled && onSwitchToSignup ? (
          <Button type="button" variant="ghost" size="sm" onClick={onSwitchToSignup}>
            <Trans>Create account</Trans>
          </Button>
        ) : undefined
      }
      footer={
        instanceInfo?.signupEnabled && onSwitchToSignup ? (
          <p>
            <Trans>
              New to Subiza?{' '}
              <button
                type="button"
                onClick={onSwitchToSignup}
                className="font-medium text-primary-text transition-colors hover:underline cursor-pointer"
              >
                Create an account
              </button>
            </Trans>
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
            <Label htmlFor="login-email">
              <Trans>Email</Trans>
            </Label>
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
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="login-password">
                <Trans>Password</Trans>
              </Label>
              {onForgotPassword && (
                <button
                  type="button"
                  onClick={() => onForgotPassword(form.getValues('email'))}
                  className="cursor-pointer text-xs font-medium text-muted-foreground transition-colors hover:text-primary-text hover:underline"
                >
                  <Trans>Forgot password?</Trans>
                </button>
              )}
            </div>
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
                      ? t`Resend available in ${resendCooldown}s`
                      : t`Resend verification email`}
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
              setMagicLinkSentTo(null)
              setMagicLinkEmail(form.getValues('email'))
              setMagicLinkMode(true)
            }}
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            <span>
              <Trans>Sign in with email link</Trans>
            </span>
          </Button>

          {instanceInfo?.ssoEnabled !== false && (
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
          )}
        </form>
      </div>
    </AuthShell>
  )
}
