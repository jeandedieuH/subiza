import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useEffect } from 'react'
import { LoginForm } from '@/components/auth/login-form'
import { BrandIcon } from '@/components/brand/brand-logo'
import { SetupWizard } from '@/components/setup/setup-wizard'
import { fetchSetupStatus } from '@/lib/api'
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

function SubizaRoot() {
  const theme = useUiStore((state) => state.theme)

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
  }, [theme])

  const setupQuery = useQuery({
    queryKey: ['setup-status'],
    queryFn: fetchSetupStatus
  })

  const sessionQuery = authClient.useSession()

  function refreshView() {
    void sessionQuery.refetch()
    void setupQuery.refetch()
  }

  if (setupQuery.isLoading || sessionQuery.isPending) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background text-xs text-subtle-foreground">
        <BrandIcon className="h-10 w-10 animate-pulse" />
        Connecting to Subiza...
      </div>
    )
  }

  if (setupQuery.data && !setupQuery.data.initialized) {
    return <SetupWizard onComplete={refreshView} />
  }

  if (!sessionQuery.data?.user) {
    return <LoginForm onSuccess={refreshView} />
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
