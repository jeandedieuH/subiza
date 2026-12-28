import {
  BRAND_COLOR_50,
  BRAND_COLOR_700,
  DEFAULT_BRAND_COLOR,
  DEFAULT_BRAND_FOREGROUND
} from './brand-contrast'

/** Widget tokens live in a lean module so unused platform scales stay out of the bundle. */

export const STATUS_DESTRUCTIVE_600 = '#DC2626'

/**
 * Widget surfaces stay strictly neutral (zero green/warm cast) so any
 * workspace-provided brand color pairs cleanly without clashing with Subiza's
 * own dashboard palette.
 */
export const WIDGET_TOKENS = {
  brand: DEFAULT_BRAND_COLOR,
  brandForeground: DEFAULT_BRAND_FOREGROUND,
  brandText: BRAND_COLOR_700,
  brandSubtle: BRAND_COLOR_50,
  canvas: '#FFFFFF',
  body: '#F4F4F5',
  text: '#18181B',
  textMuted: '#52525B',
  textFaint: '#63636B',
  icon: '#52525B',
  border: '#E4E4E7',
  inputBorder: '#D4D4D8',
  danger: STATUS_DESTRUCTIVE_600,
  mutedWash: 'rgb(9 9 11/6%)',
  overlayShadow: '0 20px 50px rgb(0 0 0/18%)',
  launcherShadow: '0 10px 25px rgb(0 0 0/20%)',
  launcherShadowHover: '0 14px 30px rgb(0 0 0/26%)'
} as const

/** Brand-neutral dark theme surface overrides for the embeddable widget. */
export const WIDGET_DARK_TOKENS = {
  canvas: '#141417',
  body: '#0B0B0D',
  surface: '#1E1E22',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  textFaint: '#8E8E96',
  icon: '#A1A1AA',
  border: '#27272A',
  inputBorder: '#3F3F46',
  mutedWash: 'rgb(255 255 255/8%)',
  overlayShadow: '0 24px 60px rgb(0 0 0/55%)'
} as const
