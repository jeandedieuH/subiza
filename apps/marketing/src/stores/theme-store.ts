import { create } from 'zustand'

export type MarketingTheme = 'dark' | 'light'

export const THEME_STORAGE_KEY = 'subiza-marketing-theme'

interface ThemeState {
  theme: MarketingTheme
  hydrateTheme: () => void
  setTheme: (theme: MarketingTheme) => void
  toggleTheme: () => void
}

function applyThemeToDocument(theme: MarketingTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme === 'dark')
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage can be unavailable in hardened browsing contexts.
  }
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: 'light',
  hydrateTheme: () => {
    if (typeof window === 'undefined') return
    let resolved: MarketingTheme = 'light'
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
      if (saved === 'light' || saved === 'dark') resolved = saved
    } catch {
      resolved = 'light'
    }
    document.documentElement.classList.toggle('dark', resolved === 'dark')
    set({ theme: resolved })
  },
  setTheme: (theme) => {
    applyThemeToDocument(theme)
    set({ theme })
  },
  toggleTheme: () =>
    set((state) => {
      const next: MarketingTheme = state.theme === 'dark' ? 'light' : 'dark'
      applyThemeToDocument(next)
      return { theme: next }
    })
}))
