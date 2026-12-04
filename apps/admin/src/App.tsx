import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useEffect } from 'react'
import { AdminAuthGate } from '@/components/auth/admin-auth-gate'
import { Toaster } from '@/components/ui/toast'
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

function AdminRoot() {
  const theme = useUiStore((s) => s.theme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  return (
    <AdminAuthGate>
      <RouterProvider router={router} />
    </AdminAuthGate>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AdminRoot />
      <Toaster />
    </QueryClientProvider>
  )
}
