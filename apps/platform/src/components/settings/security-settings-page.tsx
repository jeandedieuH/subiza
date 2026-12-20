import { Trans, useLingui } from '@lingui/react/macro'
import { Check, Copy, Globe, KeyRound, Loader2, ShieldCheck, ShieldOff } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { LanguageSwitcher } from '@/components/settings/language-switcher'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { authClient } from '@/lib/auth-client'
import { toast } from '@/stores/toast-store'

function extractSecretFromTotpUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') ?? ''
  } catch {
    return ''
  }
}

export function SecuritySettingsPage() {
  const { t } = useLingui()
  const session = authClient.useSession()
  const twoFactorEnabled = Boolean(
    (session.data?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled
  )

  const [password, setPassword] = useState('')
  const [totpUri, setTotpUri] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [verifyCode, setVerifyCode] = useState('')
  const [disablePassword, setDisablePassword] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  const [copiedSecret, setCopiedSecret] = useState(false)

  useEffect(() => {
    if (!totpUri) {
      setQrDataUrl(null)
      return
    }
    let cancelled = false
    void QRCode.toDataURL(totpUri, { width: 192, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null)
      })
    return () => {
      cancelled = true
    }
  }, [totpUri])

  async function handleStartEnable(e: React.FormEvent) {
    e.preventDefault()
    if (!password) return
    setIsWorking(true)
    try {
      const res = await authClient.twoFactor.enable({ password })
      if (res.error) {
        toast.error(t`Could not start 2FA enrollment`, res.error.message ?? t`Check your password`)
        return
      }
      const data = res.data as { totpURI?: string; backupCodes?: string[] } | null
      setTotpUri(data?.totpURI ?? null)
      setBackupCodes(data?.backupCodes ?? null)
      setPassword('')
    } finally {
      setIsWorking(false)
    }
  }

  async function handleVerifyEnrollment(e: React.FormEvent) {
    e.preventDefault()
    if (!verifyCode.trim()) return
    setIsWorking(true)
    try {
      const res = await authClient.twoFactor.verifyTotp({ code: verifyCode.trim() })
      if (res.error) {
        toast.error(t`Invalid verification code`, res.error.message ?? t`Try again`)
        return
      }
      setTotpUri(null)
      setVerifyCode('')
      await session.refetch()
      toast.success(t`Two-factor authentication enabled`, t`Save your backup codes somewhere safe.`)
    } finally {
      setIsWorking(false)
    }
  }

  async function handleDisable(e: React.FormEvent) {
    e.preventDefault()
    if (!disablePassword) return
    setIsWorking(true)
    try {
      const res = await authClient.twoFactor.disable({ password: disablePassword })
      if (res.error) {
        toast.error(t`Could not disable 2FA`, res.error.message ?? t`Check your password`)
        return
      }
      setDisablePassword('')
      setBackupCodes(null)
      await session.refetch()
      toast.success(t`Two-factor authentication disabled`)
    } finally {
      setIsWorking(false)
    }
  }

  async function handleRegenerateCodes() {
    if (!disablePassword) {
      toast.warning(
        t`Password required`,
        t`Enter your current password to regenerate backup codes.`
      )
      return
    }
    setIsWorking(true)
    try {
      const res = await authClient.twoFactor.generateBackupCodes({ password: disablePassword })
      if (res.error) {
        toast.error(t`Could not regenerate backup codes`, res.error.message ?? t`Check password`)
        return
      }
      const data = res.data as { backupCodes?: string[] } | null
      setBackupCodes(data?.backupCodes ?? null)
      toast.success(t`Generated 10 fresh backup codes`)
    } finally {
      setIsWorking(false)
    }
  }

  const manualSecret = totpUri ? extractSecretFromTotpUri(totpUri) : ''

  return (
    <PageShell>
      <PageHeader
        title={t`Account Security & Preferences`}
        description={t`Manage TOTP two-factor authentication, recovery codes, and dashboard language.`}
        badge={
          <Badge dot pill tone={twoFactorEnabled ? 'success' : 'neutral'}>
            {twoFactorEnabled ? t`2FA Enabled` : t`2FA Off`}
          </Badge>
        }
      />

      <PageContent maxWidth="md">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary-text" />
              <Trans>Language & Region</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Choose your preferred dashboard language. Arabic and Hebrew automatically switch
                layout direction to RTL.
              </Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between gap-4">
            <span className="text-xs text-muted-foreground">
              <Trans>Interface locale</Trans>
            </span>
            <LanguageSwitcher />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-primary-text" />
              <Trans>Authenticator App (TOTP)</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Protect your Subiza account with a 6-digit code from 1Password, Google
                Authenticator, or Authy.
              </Trans>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!twoFactorEnabled && !totpUri ? (
              <form onSubmit={(e) => void handleStartEnable(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="enable-2fa-password">
                    <Trans>Confirm your current password</Trans>
                  </Label>
                  <Input
                    id="enable-2fa-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t`Enter current password`}
                    required
                  />
                </div>
                <Button type="submit" disabled={isWorking}>
                  {isWorking ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  <Trans>Enable Two-Factor Authentication</Trans>
                </Button>
              </form>
            ) : null}

            {totpUri ? (
              <div className="space-y-4 rounded-xl border border-border/80 bg-background/60 p-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={t`2FA QR code`}
                      className="h-44 w-44 rounded-lg border border-border bg-white p-2"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-semibold text-foreground">
                      <Trans>1. Scan this QR code with your authenticator app</Trans>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <Trans>Or enter this setup key manually:</Trans>
                    </p>
                    <div className="flex items-center gap-2">
                      <code className="truncate rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs">
                        {manualSecret || totpUri}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        aria-label={t`Copy setup key`}
                        onClick={() => {
                          void navigator.clipboard.writeText(manualSecret || totpUri)
                          setCopiedSecret(true)
                          window.setTimeout(() => setCopiedSecret(false), 1500)
                        }}
                      >
                        {copiedSecret ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  </div>
                </div>

                <form onSubmit={(e) => void handleVerifyEnrollment(e)} className="space-y-2.5">
                  <Label htmlFor="verify-totp-code">
                    <Trans>2. Enter the 6-digit code to activate 2FA</Trans>
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="verify-totp-code"
                      inputMode="numeric"
                      maxLength={8}
                      value={verifyCode}
                      onChange={(e) => setVerifyCode(e.target.value)}
                      placeholder="123456"
                      className="max-w-44 font-mono"
                    />
                    <Button type="submit" disabled={isWorking}>
                      <Trans>Verify &amp; Activate</Trans>
                    </Button>
                  </div>
                </form>
              </div>
            ) : null}

            {twoFactorEnabled ? (
              <form onSubmit={(e) => void handleDisable(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="manage-2fa-password">
                    <Trans>Current password</Trans>
                  </Label>
                  <Input
                    id="manage-2fa-password"
                    type="password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder={t`Enter password to manage 2FA`}
                    required
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isWorking}
                    onClick={() => void handleRegenerateCodes()}
                  >
                    <Trans>Regenerate 10 Backup Codes</Trans>
                  </Button>
                  <Button type="submit" variant="destructive" disabled={isWorking}>
                    <ShieldOff className="h-3.5 w-3.5" />
                    <Trans>Disable 2FA</Trans>
                  </Button>
                </div>
              </form>
            ) : null}

            {backupCodes && backupCodes.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-warning/40 bg-warning-subtle/30 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    <Trans>Recovery Backup Codes (save these now)</Trans>
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      void navigator.clipboard.writeText(backupCodes.join('\n'))
                      toast.success(t`Backup codes copied`)
                    }}
                  >
                    <Copy className="h-3 w-3" />
                    <Trans>Copy all</Trans>
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {backupCodes.map((code) => (
                    <code
                      key={code}
                      className="rounded border border-border/70 bg-card px-2 py-1 text-center font-mono text-xs"
                    >
                      {code}
                    </code>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </PageContent>
    </PageShell>
  )
}
