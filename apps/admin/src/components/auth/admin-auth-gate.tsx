import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react'
import { type FormEvent, type ReactNode, useState } from 'react'
import { BrandIcon, BrandLogo } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AdminApiError, fetchAdminMe } from '@/lib/admin-api'
import { AdminAuthProvider } from '@/lib/admin-auth-context'
import { authClient } from '@/lib/auth-client'

export function AdminAuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const sessionQuery = authClient.useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const meQuery = useQuery({
    queryKey: ['admin-me'],
    queryFn: fetchAdminMe,
    enabled: Boolean(sessionQuery.data?.user),
    retry: false
  })

  async function handleSignIn(event: FormEvent) {
    event.preventDefault()
    setAuthError(null)
    setIsSubmitting(true)
    try {
      const res = await authClient.signIn.email({
        email: email.trim(),
        password
      })
      if (res.error) {
        setAuthError(res.error.message ?? 'Sign-in failed')
        return
      }
      if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setNeedsTwoFactor(true)
        return
      }
      await sessionQuery.refetch()
      await queryClient.invalidateQueries({ queryKey: ['admin-me'] })
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign-in failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleVerifyTotp(event: FormEvent) {
    event.preventDefault()
    setAuthError(null)
    setIsSubmitting(true)
    try {
      const res = await authClient.twoFactor.verifyTotp({ code: totpCode.trim() })
      if (res.error) {
        setAuthError(res.error.message ?? 'Invalid verification code')
        return
      }
      setNeedsTwoFactor(false)
      setTotpCode('')
      await sessionQuery.refetch()
      await queryClient.invalidateQueries({ queryKey: ['admin-me'] })
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : '2FA verification failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleSignOut() {
    await authClient.signOut()
    queryClient.clear()
    await sessionQuery.refetch()
  }

  if (sessionQuery.isPending || (sessionQuery.data?.user && meQuery.isLoading)) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center gap-3 overflow-hidden bg-background px-4">
        <div
          aria-hidden="true"
          className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-80 opacity-65"
        />
        <BrandIcon className="relative z-10 h-9 w-9 animate-pulse" />
        <p className="relative z-10 font-mono type-caption tracking-wider text-muted-foreground">
          Authenticating Subiza Control Plane...
        </p>
      </div>
    )
  }

  if (!sessionQuery.data?.user) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
        <div
          aria-hidden="true"
          className="surface-grid pointer-events-none absolute inset-0 opacity-35"
        />
        <div
          aria-hidden="true"
          className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-96 opacity-70"
        />
        <Card className="auth-fade-up relative z-10 w-full max-w-md border-border/90 bg-card/95 backdrop-blur-md">
          <CardHeader className="space-y-3">
            <div className="flex items-center justify-between">
              <BrandLogo className="h-6" />
              <Badge dot pill tone="accent">
                Admin Control Plane
              </Badge>
            </div>
            <div>
              <CardTitle>
                {needsTwoFactor ? 'Two-Factor Verification' : 'Operator Sign In'}
              </CardTitle>
              <CardDescription>
                {needsTwoFactor
                  ? 'Enter the 6-digit TOTP code from your authenticator app.'
                  : 'Sign in with a Subiza platform administrator account to manage Cloud AI, workspaces, and fleet telemetry.'}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {needsTwoFactor ? (
              <form onSubmit={handleVerifyTotp} className="space-y-4">
                <div>
                  <Label htmlFor="admin-totp">Authentication code</Label>
                  <Input
                    id="admin-totp"
                    value={totpCode}
                    onChange={(event) => setTotpCode(event.target.value)}
                    placeholder="123456"
                    className="font-mono tracking-widest"
                    required
                  />
                </div>
                {authError ? <p className="text-xs text-destructive">{authError}</p> : null}
                <div className="flex items-center gap-2">
                  <Button type="submit" className="flex-1" disabled={isSubmitting}>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {isSubmitting ? 'Verifying...' : 'Verify & Continue'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setNeedsTwoFactor(false)}
                    disabled={isSubmitting}
                  >
                    Back
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <Label htmlFor="admin-email">Operator email</Label>
                  <Input
                    id="admin-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="ops@subiza.xyz"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="admin-password">Password</Label>
                  <Input
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter password"
                    required
                  />
                </div>
                {authError ? <p className="text-xs text-destructive">{authError}</p> : null}
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {isSubmitting ? 'Signing in...' : 'Sign in to Admin'}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  if (meQuery.error || !meQuery.data || meQuery.data.user.platformRole === 'user') {
    const errMsg =
      meQuery.error instanceof AdminApiError
        ? meQuery.error.message
        : 'Platform administrator access required'
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md border-destructive/35">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle>Platform Access Denied</CardTitle>
            </div>
            <CardDescription>{errMsg}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs text-muted-foreground">
            <p>
              Signed in as{' '}
              <span className="font-mono text-foreground">{sessionQuery.data.user.email}</span>.
            </p>
            <div className="rounded-lg border border-border/80 bg-muted/50 p-3 font-mono type-caption text-foreground/90">
              Set <span className="text-primary-text">ADMIN_ALLOWLIST_EMAILS</span> in server env or
              assign{' '}
              <span className="text-primary-text">platform_role = &apos;super_admin&apos;</span> in
              Postgres.
            </div>
            <Button variant="secondary" className="w-full" onClick={() => void handleSignOut()}>
              <LogOut className="h-3.5 w-3.5" />
              Sign out &amp; switch account
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <AdminAuthProvider value={{ me: meQuery.data, onSignedOut: () => void handleSignOut() }}>
      {children}
    </AdminAuthProvider>
  )
}
