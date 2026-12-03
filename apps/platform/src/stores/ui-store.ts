import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemeMode = 'dark' | 'light'

interface UiState {
  theme: ThemeMode
  activeWorkspaceId: string | null
  isSidebarCollapsed: boolean
  toggleTheme: () => void
  setActiveWorkspaceId: (workspaceId: string | null) => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'dark',
      activeWorkspaceId: null,
      isSidebarCollapsed: false,
      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === 'dark' ? 'light' : 'dark'
        })),
      setActiveWorkspaceId: (workspaceId) => set({ activeWorkspaceId: workspaceId }),
      toggleSidebar: () =>
        set((state) => ({
          isSidebarCollapsed: !state.isSidebarCollapsed
        })),
      setSidebarCollapsed: (isSidebarCollapsed) => set({ isSidebarCollapsed })
    }),
    {
      name: 'subiza-ui-state'
    }
  )
)
