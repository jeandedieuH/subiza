import { BRAND_COLORS, SEMANTIC_COLOR_TOKENS, STATUS_COLORS } from '@subiza/shared/design-tokens'
import { Uniwind, useUniwind } from 'uniwind'

export type ThemePreference = 'system' | 'light' | 'dark'

/**
 * Returns the active semantic palette from `@subiza/shared` matching the current Uniwind theme.
 * Use Tailwind/Uniwind classes (`bg-background`, `text-foreground`, etc.) for Views/Text, and use
 * this hook only for native props that require concrete strings (icons, RefreshControl, nav headers).
 */
export function useThemeColors() {
  const { theme } = useUniwind()
  const activeMode = theme === 'dark' ? 'dark' : 'light'

  return {
    mode: activeMode,
    isDark: activeMode === 'dark',
    ...SEMANTIC_COLOR_TOKENS[activeMode],
    brand: BRAND_COLORS,
    status: STATUS_COLORS
  }
}

/** Applies light, dark, or OS-adaptive theme across Uniwind. */
export function applyAppTheme(mode: ThemePreference): void {
  if (mode === 'system') {
    Uniwind.setTheme('system')
    return
  }
  Uniwind.setTheme(mode)
}
