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
  body: '#F8FAFC',
  text: '#0F172A',
  textMuted: '#64748B',
  textFaint: '#94A3B8',
  icon: '#475569',
  border: '#E2E8F0',
  inputBorder: '#CBD5E1',
  danger: STATUS_DESTRUCTIVE_600,
  mutedWash: 'rgb(15 23 42 / 0.08)',
  overlayShadow: '0 20px 50px rgb(15 23 42 / 0.22)',
  launcherShadow: '0 10px 25px rgb(15 23 42 / 0.22)',
  launcherShadowHover: '0 14px 30px rgb(15 23 42 / 0.28)'
} as const

/** Dark theme surface overrides for the embeddable widget, aligned with Subiza dark palette. */
export const WIDGET_DARK_TOKENS = {
  canvas: '#111317',
  body: '#0B0C0E',
  surface: '#181B21',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  textFaint: '#71717A',
  icon: '#A1A1AA',
  border: '#232730',
  inputBorder: '#2A2F38',
  mutedWash: 'rgb(255 255 255 / 0.08)',
  overlayShadow: '0 24px 60px rgb(0 0 0 / 0.55)'
} as const
