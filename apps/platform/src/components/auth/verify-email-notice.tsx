import { ArrowLeft, Loader2, MailCheck, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth-client'
import { AuthAlert } from './auth-alert'
import { AuthShell } from './auth-shell'

export interface VerifyEmailNoticeProps {
  email: string
  onBackToLogin: () => void
}

export function VerifyEmailNotice({ email, onBackToLogin }: VerifyEmailNoticeProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)

  async function handleResend() {
    setStatusMessage(null)
    setErrorMessage(null)
    setIsSending(true)
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL: window.location.origin
      })
      if (result.error) {
        setErrorMessage(result.error.message ?? 'Could not resend verification email.')
        return
      }
      setStatusMessage('Verification link sent. Check your inbox.')
    } catch {
      setErrorMessage('Unable to resend verification email right now.')
    } finally {
      setIsSending(false)
    }
  }

  return (
    <AuthShell
      variant="verify"
      title="Check your inbox"
      description="We sent a confirmation link to activate your account and launch your workspace."
      headerIcon={
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary-subtle text-primary-text shadow-sm">
          <MailCheck className="h-5 w-5" aria-hidden="true" />
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-muted/70 px-3 py-2.5 text-center font-mono text-xs text-foreground">
          {email}
        </div>

        <ol className="space-y-2 rounded-lg border border-border/70 bg-background/60 p-3.5 text-xs text-muted-foreground">
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary-subtle font-mono type-micro font-semibold text-primary-text">
              1
            </span>
            <span>Open the verification email from Subiza in your inbox.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary-subtle font-mono type-micro font-semibold text-primary-text">
              2
            </span>
            <span>Click the link to activate your account and create your workspace.</span>
          </li>
        </ol>

        {statusMessage && <AuthAlert tone="success" message={statusMessage} />}
        {errorMessage && <AuthAlert tone="error" message={errorMessage} />}

        <div className="space-y-2.5 pt-1">
          <Button
            type="button"
            variant="secondary"
            className="h-10 w-full rounded-lg"
            disabled={isSending}
            onClick={() => void handleResend()}
          >
            {isSending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Sending...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Resend verification email</span>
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
            <span>Back to Sign In</span>
          </Button>
        </div>
      </div>
    </AuthShell>
  )
}
