import { createContext, type ReactNode, useContext } from 'react'

interface AppAuthContextValue {
  userId: string
  userEmail: string
  userName: string
  onSignedOut: () => void
}

const AppAuthContext = createContext<AppAuthContextValue | null>(null)

export function AppAuthProvider({
  value,
  children
}: {
  value: AppAuthContextValue
  children: ReactNode
}) {
  return <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>
}

export function useAppAuth() {
  const context = useContext(AppAuthContext)
  if (!context) {
    throw new Error('useAppAuth must be used inside AppAuthProvider')
  }
  return context
}
