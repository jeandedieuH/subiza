import { Trans, useLingui } from '@lingui/react/macro'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { mapAuthErrorCodeToMessage } from '@/components/auth/auth-error-messages'
import {
  buildAuthCallbackUrl,
  clearPostLoginPath,
  extractAuthUrlError,
  readPostLoginPath,
  savePostLoginPath
} from '@/components/auth/auth-redirect'
import { ForgotPasswordForm } from '@/components/auth/forgot-password-form'
import { LoginForm } from '@/components/auth/login-form'
import { ResetPasswordForm } from '@/components/auth/reset-password-form'
import { SignupForm } from '@/components/auth/signup-form'
import { BrandIcon } from '@/components/brand/brand-logo'
import { AcceptInvitePage } from '@/components/onboarding/accept-invite-page'
import { SetupWizard } from '@/components/setup/setup-wizard'
import { Button } from '@/components/ui/button'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import { Toaster } from '@/components/ui/toast'
import { fetchInstanceInfo } from '@/lib/api'
import { AppAuthProvider } from '@/lib/app-auth-context'
import { authClient } from '@/lib/auth-client'
import { router } from '@/router'
import { useUiStore } from '@/stores/ui-store'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1
    }
  }
})

const PENDING_PLAN_KEY = 'subiza_pending_plan'
const VALID_SIGNUP_PLANS = new Set(['free', 'starter', 'growth', 'scale'])
const PRE_AUTH_PATHS = new Set(['/login', '/signup', '/forgot-password', '/reset-password'])

function extractInviteToken(pathname: string): string | null {
  const match = /^\/invite\/([^/]+)\/?$/.exec(pathname)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function capturePlanQueryParam(): string | null {
  if (typeof window === 'undefined') return null
  const plan = new URLSearchParams(window.location.search).get('plan')?.toLowerCase() ?? null
  if (plan && VALID_SIGNUP_PLANS.has(plan)) {
    window.sessionStorage.setItem(PENDING_PLAN_KEY, plan)
    return plan
  }
  const stored = window.sessionStorage.getItem(PENDING_PLAN_KEY)
  return stored && VALID_SIGNUP_PLANS.has(stored) ? stored : null
}

function SubizaRoot() {
  const { t } = useLingui()
  const theme = useUiStore((state) => state.theme)
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const [loginInitialEmail, setLoginInitialEmail] = useState('')
  const [authUrlError, setAuthUrlError] = useState<string | null>(null)
  const [selectedPlan] = useState<string | null>(() => capturePlanQueryParam())

  // Capture OAuth / verification callback errors from query params once, then clean the URL.
  useEffect(() => {
    if (window.location.pathname.startsWith('/reset-password')) return
    const urlError = extractAuthUrlError(window.location.search)
    if (!urlError) return
    const mapped = mapAuthErrorCodeToMessage(urlError.code, urlError.description)
    setAuthUrlError(typeof mapped === 'string' ? mapped : t(mapped))
    const params = new URLSearchParams(window.location.search)
    params.delete('error')
    params.delete('error_description')
    const nextSearch = params.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [t])

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
  }, [theme])

  useEffect(() => {
    function handlePopState() {
      setPathname(window.location.pathname)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  function navigatePath(nextPath: string, options?: { replace?: boolean }) {
    const current = window.location.pathname
    if (options?.replace) {
      window.history.replaceState(null, '', nextPath)
    } else if (current !== nextPath) {
      window.history.pushState(null, '', nextPath)
    }
    setPathname(new URL(nextPath, window.location.origin).pathname)
  }

  function handleAuthSuccess() {
    setAuthUrlError(null)
    const pendingPath = readPostLoginPath()
    if (pendingPath) {
      clearPostLoginPath()
      navigatePath(pendingPath)
    } else if (PRE_AUTH_PATHS.has(pathname)) {
      navigatePath('/', { replace: true })
    }
    refreshView()
  }

  function handleSignedOut() {
    clearPostLoginPath()
    setAuthUrlError(null)
    setLoginInitialEmail('')
    navigatePath('/login', { replace: true })
    refreshView()
  }

  const instanceQuery = useQuery({
    queryKey: ['instance-info'],
    queryFn: fetchInstanceInfo
  })

  const sessionQuery = authClient.useSession()

  function refreshView() {
    void sessionQuery.refetch()
    void instanceQuery.refetch()
    void queryClient.invalidateQueries({ queryKey: ['workspaces'] })
  }

  if (instanceQuery.isLoading || sessionQuery.isPending) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center gap-3 overflow-hidden bg-background px-4">
        <div
          aria-hidden="true"
          className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-80 opacity-65"
        />
        <BrandIcon className="relative z-10 h-9 w-9 animate-pulse" />
        <p className="relative z-10 font-mono type-caption tracking-wider text-muted-foreground">
          <Trans>Connecting to Subiza...</Trans>
        </p>
      </div>
    )
  }

  if (instanceQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border/80 bg-card p-6 surface-elevated">
          <BrandIcon className="mx-auto h-8 w-8" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              <Trans>Unable to reach Subiza server</Trans>
            </p>
            <p className="text-xs text-muted-foreground">
              {instanceQuery.error instanceof Error
                ? instanceQuery.error.message
                : t`Check that the API server is running and reachable.`}
            </p>
          </div>
          <Button type="button" size="sm" onClick={refreshView}>
            <Trans>Retry connection</Trans>
          </Button>
        </div>
      </div>
    )
  }

  const instanceInfo = instanceQuery.data
  if (instanceInfo?.setupRequired) {
    return <SetupWizard onComplete={refreshView} />
  }

  const inviteToken = extractInviteToken(pathname)
  if (inviteToken) {
    return (
      <AcceptInvitePage
        token={inviteToken}
        sessionUser={
          sessionQuery.data?.user
            ? {
                id: sessionQuery.data.user.id,
                email: sessionQuery.data.user.email,
                name: sessionQuery.data.user.name
              }
            : null
        }
        onJoined={() => {
          clearPostLoginPath()
          navigatePath('/')
          refreshView()
        }}
        onSignedOut={refreshView}
        onNavigateToLogin={(email) => {
          savePostLoginPath(pathname)
          setLoginInitialEmail(email ?? '')
          setAuthUrlError(null)
          navigatePath('/login')
        }}
      />
    )
  }

  const storedPostLoginPath = readPostLoginPath()
  const authCallbackURL = buildAuthCallbackUrl({
    origin: window.location.origin,
    postLoginPath: storedPostLoginPath,
    selectedPlan
  })

  if (!sessionQuery.data?.user) {
    if (pathname.startsWith('/forgot-password')) {
      return (
        <ForgotPasswordForm
          initialEmail={loginInitialEmail}
          onBackToLogin={() => {
            setAuthUrlError(null)
            navigatePath('/login')
          }}
        />
      )
    }
    if (pathname.startsWith('/reset-password')) {
      return (
        <ResetPasswordForm
          onSuccess={() => {
            setAuthUrlError(null)
            navigatePath('/login', { replace: true })
          }}
          onRequestNewLink={() => {
            setAuthUrlError(null)
            navigatePath('/forgot-password', { replace: true })
          }}
        />
      )
    }
    if (pathname.startsWith('/signup') && instanceInfo?.signupEnabled) {
      return (
        <SignupForm
          instanceInfo={instanceInfo}
          initialError={authUrlError ?? undefined}
          onSignedUp={handleAuthSuccess}
          onSwitchToLogin={() => {
            setAuthUrlError(null)
            navigatePath('/login')
          }}
        />
      )
    }
    const isBlockedSignupAttempt = pathname.startsWith('/signup') && !instanceInfo?.signupEnabled
    const notice = storedPostLoginPath
      ? t`Sign in to accept your workspace invitation.`
      : isBlockedSignupAttempt
        ? t`Public sign-up is disabled on this instance. Ask an administrator for an invitation.`
        : undefined
    return (
      <LoginForm
        instanceInfo={instanceInfo}
        notice={notice}
        initialEmail={loginInitialEmail}
        initialError={authUrlError ?? undefined}
        callbackURL={authCallbackURL}
        onSuccess={handleAuthSuccess}
        onForgotPassword={(email) => {
          setLoginInitialEmail(email)
          setAuthUrlError(null)
          navigatePath('/forgot-password')
        }}
        onSwitchToSignup={() => {
          setAuthUrlError(null)
          navigatePath('/signup')
        }}
      />
    )
  }

  return (
    <AppAuthProvider
      value={{
        userId: sessionQuery.data.user.id,
        userEmail: sessionQuery.data.user.email,
        userName: sessionQuery.data.user.name,
        onSignedOut: handleSignedOut
      }}
    >
      <RouterProvider router={router} />
    </AppAuthProvider>
  )
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SubizaRoot />
        <Toaster />
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
