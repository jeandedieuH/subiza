import { createContext, type ReactNode, useContext } from 'react'

interface RealtimeContextValue {
  sendTyping: (conversationId: string, isTyping: boolean) => void
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null)

export function RealtimeProvider({
  value,
  children
}: {
  value: RealtimeContextValue
  children: ReactNode
}) {
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}

export function useRealtime() {
  const context = useContext(RealtimeContext)
  if (!context) {
    throw new Error('useRealtime must be used inside RealtimeProvider')
  }
  return context
}
