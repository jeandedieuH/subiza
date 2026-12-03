import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { LoginForm } from '@/components/auth/login-form'
import { SignupForm } from '@/components/auth/signup-form'
import { BrandIcon } from '@/components/brand/brand-logo'
import { AcceptInvitePage } from '@/components/onboarding/accept-invite-page'
import { SetupWizard } from '@/components/setup/setup-wizard'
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

function extractInviteToken(pathname: string): string | null {
  const match = /^\/invite\/([^/]+)\/?$/.exec(pathname)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function SubizaRoot() {
  const theme = useUiStore((state) => state.theme)
  const [pathname, setPathname] = useState(() => window.location.pathname)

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

  function navigatePath(nextPath: string) {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath)
      setPathname(nextPath)
    }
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
      <div className="relative flex min-h-screen flex-col items-center justify-center gap-4 overflow-hidden bg-background px-4">
        <div
          aria-hidden="true"
          className="surface-grid pointer-events-none absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_60%_50%_at_50%_50%,#000_25%,transparent_100%)]"
        />
        <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-card/90 shadow-lg backdrop-blur-sm">
            <BrandIcon className="h-8 w-8 animate-pulse" />
          </div>
          <p className="font-mono type-caption tracking-wider text-muted-foreground">
            Connecting to Subiza...
          </p>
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
          navigatePath('/')
          refreshView()
        }}
        onNavigateToLogin={() => navigatePath('/login')}
      />
    )
  }

  if (!sessionQuery.data?.user) {
    if (pathname.startsWith('/signup') && instanceInfo?.signupEnabled) {
      return (
        <SignupForm
          instanceInfo={instanceInfo}
          onSignedUp={refreshView}
          onSwitchToLogin={() => navigatePath('/login')}
        />
      )
    }
    return (
      <LoginForm
        instanceInfo={instanceInfo}
        onSuccess={refreshView}
        onSwitchToSignup={() => navigatePath('/signup')}
      />
    )
  }

  return (
    <AppAuthProvider
      value={{
        userId: sessionQuery.data.user.id,
        userEmail: sessionQuery.data.user.email,
        userName: sessionQuery.data.user.name,
        onSignedOut: refreshView
      }}
    >
      <RouterProvider router={router} />
    </AppAuthProvider>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SubizaRoot />
    </QueryClientProvider>
  )
}
