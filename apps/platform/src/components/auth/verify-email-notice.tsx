import { Trans, useLingui } from '@lingui/react/macro'
import { ArrowLeft, CheckCircle2, Loader2, MailCheck, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'
import { AuthAlert } from './auth-alert'
import { AuthShell } from './auth-shell'

export interface VerifyEmailNoticeProps {
  email: string
  callbackURL?: string | undefined
  onVerified?: (() => void) | undefined
  onBackToLogin: () => void
}

export function VerifyEmailNotice({
  email,
  callbackURL,
  onVerified,
  onBackToLogin
}: VerifyEmailNoticeProps) {
  const { t } = useLingui()
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const [isSending, setIsSending] = useState(false)
  const [isChecking, setIsChecking] = useState(false)

  const checkVerificationStatus = useCallback(
    async (manual: boolean) => {
      if (manual) {
        setIsChecking(true)
        setStatusMessage(null)
        setErrorMessage(null)
      }
      try {
        const session = await authClient.getSession()
        if (session.data?.user?.emailVerified) {
          toast.success(t`Email verified`, t`Opening workspace setup...`)
          onVerified?.()
          return
        }
        if (manual) {
          setErrorMessage(
            t`We haven't detected verification yet. Open the link in your email, then try again.`
          )
        }
      } catch {
        if (manual) {
          setErrorMessage(t`Unable to check verification status right now.`)
        }
      } finally {
        if (manual) {
          setIsChecking(false)
        }
      }
    },
    [onVerified, t]
  )

  useEffect(() => {
    if (!onVerified) return
    function handleFocus() {
      void checkVerificationStatus(false)
    }
    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void checkVerificationStatus(false)
      }
    }
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [checkVerificationStatus, onVerified])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => {
      setCooldown((prev) => prev - 1)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  async function handleResend() {
    if (cooldown > 0) return
    setStatusMessage(null)
    setErrorMessage(null)
    setIsSending(true)
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL: callbackURL ?? window.location.origin
      })
      if (result.error) {
        const msg = result.error.message ?? t`Could not resend verification email.`
        setErrorMessage(msg)
        toast.error(t`Could not resend email`, msg)
        return
      }
      setCooldown(30)
      setStatusMessage(t`Fresh verification link sent. Check your inbox.`)
      toast.success(t`Verification email sent`, t`Check ${email} for the fresh link.`)
    } catch {
      const msg = t`Unable to resend verification email right now.`
      setErrorMessage(msg)
      toast.error(t`Could not resend email`, msg)
    } finally {
      setIsSending(false)
    }
  }

  return (
    <AuthShell
      align="center"
      title={t`Check your inbox`}
      description={t`Confirm your email address to activate your account and create your workspace.`}
      steps={[
        {
          label: t({ message: 'Account', comment: 'Signup onboarding progress step label' }),
          status: 'complete'
        },
        { label: t`Verify email`, status: 'current' },
        {
          label: t({ message: 'Workspace', comment: 'Signup onboarding progress step label' }),
          status: 'upcoming'
        }
      ]}
      headerIcon={
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text">
          <MailCheck className="h-5 w-5" aria-hidden="true" />
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5 text-center font-mono text-xs text-foreground">
          {email}
        </div>

        <div className="space-y-2.5 rounded-xl border border-border/70 bg-card/60 p-4 text-start">
          <p className="font-mono type-caption font-medium uppercase tracking-wider text-subtle-foreground">
            <Trans>What happens next</Trans>
          </p>
          <ol className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary-subtle font-mono type-micro font-semibold text-primary-text">
                1
              </span>
              <span>
                <Trans>
                  Open the email sent to{' '}
                  <span className="font-medium text-foreground">{email}</span> (check spam if it
                  doesn&apos;t arrive within a minute).
                </Trans>
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary-subtle font-mono type-micro font-semibold text-primary-text">
                2
              </span>
              <span>
                <Trans>
                  Click the verification link — you&apos;ll be signed in automatically and taken
                  straight to workspace setup.
                </Trans>
              </span>
            </li>
          </ol>
        </div>

        {statusMessage && <AuthAlert tone="success" message={statusMessage} />}
        {errorMessage && <AuthAlert tone="error" message={errorMessage} />}

        <div className="space-y-2.5 pt-1">
          {onVerified && (
            <Button
              type="button"
              size="lg"
              className="h-10 w-full rounded-lg"
              disabled={isChecking}
              onClick={() => void checkVerificationStatus(true)}
            >
              {isChecking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    <Trans>Checking...</Trans>
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>
                    <Trans>I&apos;ve verified my email</Trans>
                  </span>
                </>
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            className="h-10 w-full rounded-lg bg-card/80"
            disabled={isSending || cooldown > 0}
            onClick={() => void handleResend()}
          >
            {isSending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  <Trans comment="Loading state while resending verification email">
                    Sending...
                  </Trans>
                </span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>
                  {cooldown > 0 ? t`Resend in ${cooldown}s` : t`Resend verification email`}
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
