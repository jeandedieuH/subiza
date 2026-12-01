import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { LoginForm } from '@/components/auth/login-form'
import { AppShell } from '@/components/layout/app-shell'
import { SetupWizard } from '@/components/setup/setup-wizard'
import { fetchSetupStatus } from '@/lib/api'
import { authClient } from '@/lib/auth-client'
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
  const [, setNavTick] = useState(0)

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
    setNavTick((tick) => tick + 1)
    void sessionQuery.refetch()
    void setupQuery.refetch()
  }

  if (setupQuery.isLoading || sessionQuery.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs text-subtle-foreground">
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
    <AppShell
      userId={sessionQuery.data.user.id}
      userEmail={sessionQuery.data.user.email}
      userName={sessionQuery.data.user.name}
      onSignedOut={refreshView}
    />
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SubizaRoot />
    </QueryClientProvider>
  )
}
