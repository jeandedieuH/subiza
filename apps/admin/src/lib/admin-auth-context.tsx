import { createContext, type ReactNode, useContext } from 'react'
import type { AdminMeDto } from '@/lib/admin-api'

interface AdminAuthContextValue {
  me: AdminMeDto
  onSignedOut: () => void
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null)

export function AdminAuthProvider({
  value,
  children
}: {
  value: AdminAuthContextValue
  children: ReactNode
}) {
  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext)
  if (!ctx) throw new Error('useAdminAuth must be used inside <AdminAuthProvider>')
  return ctx
}
