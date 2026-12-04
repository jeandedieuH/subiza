import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemeMode = 'dark' | 'light'

interface AdminUiState {
  theme: ThemeMode
  isSidebarCollapsed: boolean
  isCommandPaletteOpen: boolean
  toggleTheme: () => void
  toggleSidebar: () => void
  setCommandPaletteOpen: (open: boolean) => void
}

export const useUiStore = create<AdminUiState>()(
  persist(
    (set) => ({
      theme: 'dark',
      isSidebarCollapsed: false,
      isCommandPaletteOpen: false,
      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === 'dark' ? 'light' : 'dark'
        })),
      toggleSidebar: () =>
        set((state) => ({
          isSidebarCollapsed: !state.isSidebarCollapsed
        })),
      setCommandPaletteOpen: (isCommandPaletteOpen) => set({ isCommandPaletteOpen })
    }),
    {
      name: 'subiza-admin-ui-state',
      partialize: (state) => ({
        theme: state.theme,
        isSidebarCollapsed: state.isSidebarCollapsed
      })
    }
  )
)
