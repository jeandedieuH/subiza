import type { TeamSummary, WorkspaceSummary } from '@subiza/shared'
import { createContext, type ReactNode, useContext } from 'react'

interface WorkspaceContextValue {
  workspaces: WorkspaceSummary[]
  currentWorkspace: WorkspaceSummary | null
  workspaceId: string | null
  teams: TeamSummary[]
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function WorkspaceProvider({
  value,
  children
}: {
  value: WorkspaceContextValue
  children: ReactNode
}) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider')
  }
  return context
}
