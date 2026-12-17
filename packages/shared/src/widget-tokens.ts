import {
  BRAND_COLOR_50,
  BRAND_COLOR_700,
  DEFAULT_BRAND_COLOR,
  DEFAULT_BRAND_FOREGROUND
} from './brand-contrast'

/** Widget tokens live in a lean module so unused platform scales stay out of the bundle. */

export const STATUS_DESTRUCTIVE_600 = '#DC2626'

export const WIDGET_TOKENS = {
  brand: DEFAULT_BRAND_COLOR,
  brandForeground: DEFAULT_BRAND_FOREGROUND,
  brandText: BRAND_COLOR_700,
  brandSubtle: BRAND_COLOR_50,
  canvas: '#FFFFFF',
  body: '#FFFCF5',
  text: '#152F29',
  textMuted: '#485D55',
  textFaint: '#53675E',
  icon: '#53675E',
  border: '#DEDFD4',
  inputBorder: '#D5D8CA',
  danger: STATUS_DESTRUCTIVE_600,
  mutedWash: 'rgb(21 47 41/8%)',
  overlayShadow: '0 20px 50px rgb(16 36 31/22%)',
  launcherShadow: '0 10px 25px rgb(16 36 31/22%)',
  launcherShadowHover: '0 14px 30px rgb(16 36 31/28%)'
} as const

/** Dark theme surface overrides for the embeddable widget, aligned with Subiza dark palette. */
export const WIDGET_DARK_TOKENS = {
  canvas: '#19332C',
  body: '#10241F',
  surface: '#1A362E',
  text: '#FCF8EE',
  textMuted: '#C9D5CC',
  textFaint: '#ADBBB5',
  icon: '#ADBBB5',
  border: '#3A5249',
  inputBorder: '#49645A',
  mutedWash: 'rgb(252 248 238/8%)',
  overlayShadow: '0 24px 60px rgb(0 0 0/55%)'
} as const
