/**
 * Canonical design tokens for all Subiza product surfaces.
 *
 * Platform CSS is generated from these values, while the widget and email
 * renderers import the serializable groups they need directly.
 */

import {
  BRAND_COLOR_50,
  BRAND_COLOR_500,
  BRAND_COLOR_700,
  DEFAULT_BRAND_COLOR,
  DEFAULT_BRAND_FOREGROUND
} from './brand-contrast'
import { STATUS_DESTRUCTIVE_600 } from './widget-tokens'

export * from './brand-contrast'
export * from './foundation-tokens'
export * from './widget-tokens'

export const BRAND_COLORS = {
  50: BRAND_COLOR_50,
  100: '#F9F0D8',
  200: '#F0E0B2',
  300: '#DCC88E',
  400: '#DAB753',
  500: BRAND_COLOR_500,
  600: '#B68C20',
  700: BRAND_COLOR_700,
  800: '#6D5117',
  900: '#493513',
  950: '#261C0D'
} as const

export const NEUTRAL_COLORS = {
  50: '#FAFAFA',
  100: '#F4F4F5',
  200: '#E4E4E7',
  300: '#D4D4D8',
  400: '#A1A1AA',
  500: '#71717A',
  600: '#52525B',
  700: '#3F3F46',
  800: '#27272A',
  900: '#18181B',
  950: '#09090B'
} as const

export const STATUS_COLORS = {
  destructive: {
    50: '#FEF2F2',
    100: '#FEE2E2',
    200: '#FECACA',
    300: '#FCA5A5',
    400: '#F87171',
    500: '#EF4444',
    600: STATUS_DESTRUCTIVE_600,
    700: '#B91C1C',
    800: '#991B1B',
    900: '#7F1D1D',
    950: '#450A0A'
  },
  success: {
    50: '#ECFDF5',
    100: '#D1FAE5',
    200: '#A7F3D0',
    300: '#6EE7B7',
    400: '#34D399',
    500: '#10B981',
    600: '#059669',
    700: '#047857',
    800: '#065F46',
    900: '#064E3B',
    950: '#022C22'
  },
  warning: {
    50: '#FFF7ED',
    100: '#FFEDD5',
    200: '#FED7AA',
    300: '#FDBA74',
    400: '#FB923C',
    500: '#F97316',
    600: '#EA580C',
    700: '#C2410C',
    800: '#9A3412',
    900: '#7C2D12',
    950: '#431407'
  },
  info: {
    50: '#EFF6FF',
    100: '#DBEAFE',
    200: '#BFDBFE',
    300: '#93C5FD',
    400: '#60A5FA',
    500: '#3B82F6',
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
    900: '#1E3A8A',
    950: '#172554'
  }
} as const

export const SEMANTIC_COLOR_TOKENS = {
  light: {
    background: NEUTRAL_COLORS[50],
    foreground: NEUTRAL_COLORS[950],
    card: '#FFFFFF',
    cardForeground: NEUTRAL_COLORS[950],
    popover: '#FFFFFF',
    popoverForeground: NEUTRAL_COLORS[950],
    muted: NEUTRAL_COLORS[100],
    mutedForeground: NEUTRAL_COLORS[600],
    subtleForeground: NEUTRAL_COLORS[500],
    secondary: NEUTRAL_COLORS[100],
    secondaryForeground: NEUTRAL_COLORS[900],
    accent: NEUTRAL_COLORS[100],
    accentForeground: NEUTRAL_COLORS[900],
    border: NEUTRAL_COLORS[200],
    input: NEUTRAL_COLORS[200],
    ring: BRAND_COLORS[700],
    primary: BRAND_COLORS[500],
    primaryForeground: '#181207',
    primaryHover: BRAND_COLORS[600],
    primaryActive: BRAND_COLORS[700],
    primaryText: BRAND_COLORS[700],
    primarySubtle: BRAND_COLORS[50],
    destructive: STATUS_COLORS.destructive[700],
    destructiveForeground: '#FFFFFF',
    destructiveSubtle: STATUS_COLORS.destructive[50],
    success: STATUS_COLORS.success[700],
    successForeground: '#FFFFFF',
    successSubtle: STATUS_COLORS.success[50],
    warning: STATUS_COLORS.warning[700],
    warningForeground: '#FFFFFF',
    warningSubtle: STATUS_COLORS.warning[50],
    info: STATUS_COLORS.info[700],
    infoForeground: '#FFFFFF',
    infoSubtle: STATUS_COLORS.info[50]
  },
  dark: {
    background: '#0B0C0E',
    foreground: NEUTRAL_COLORS[100],
    card: '#111317',
    cardForeground: NEUTRAL_COLORS[100],
    popover: '#15181D',
    popoverForeground: NEUTRAL_COLORS[100],
    muted: '#181B21',
    mutedForeground: NEUTRAL_COLORS[400],
    subtleForeground: NEUTRAL_COLORS[500],
    secondary: '#181B21',
    secondaryForeground: NEUTRAL_COLORS[100],
    accent: '#20242B',
    accentForeground: NEUTRAL_COLORS[100],
    border: '#232730',
    input: '#2A2F38',
    ring: BRAND_COLORS[500],
    primary: BRAND_COLORS[500],
    primaryForeground: '#181207',
    primaryHover: BRAND_COLORS[400],
    primaryActive: BRAND_COLORS[600],
    primaryText: BRAND_COLORS[400],
    primarySubtle: BRAND_COLORS[950],
    destructive: STATUS_COLORS.destructive[400],
    destructiveForeground: STATUS_COLORS.destructive[950],
    destructiveSubtle: STATUS_COLORS.destructive[950],
    success: STATUS_COLORS.success[400],
    successForeground: STATUS_COLORS.success[950],
    successSubtle: STATUS_COLORS.success[950],
    warning: STATUS_COLORS.warning[400],
    warningForeground: STATUS_COLORS.warning[950],
    warningSubtle: STATUS_COLORS.warning[950],
    info: STATUS_COLORS.info[400],
    infoForeground: STATUS_COLORS.info[950],
    infoSubtle: STATUS_COLORS.info[950]
  }
} as const

export const TYPOGRAPHY_TOKENS = {
  fontSans:
    '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  fontMono:
    '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  microSize: '10px',
  microLineHeight: '14px',
  captionSize: '11px',
  captionLineHeight: '16px'
} as const

export const SHADOW_TOKENS = {
  sm: '0 1px 2px 0 rgb(9 9 11 / 0.05)',
  md: '0 4px 10px -2px rgb(9 9 11 / 0.08), 0 2px 4px -2px rgb(9 9 11 / 0.05)',
  lg: '0 16px 32px -12px rgb(9 9 11 / 0.18), 0 4px 8px -4px rgb(9 9 11 / 0.08)',
  overlay: '0 24px 64px -16px rgb(0 0 0 / 0.35)'
} as const

export const EMAIL_TOKENS = {
  background: NEUTRAL_COLORS[50],
  surface: '#FFFFFF',
  border: NEUTRAL_COLORS[200],
  text: NEUTRAL_COLORS[900],
  bodyText: NEUTRAL_COLORS[700],
  mutedText: NEUTRAL_COLORS[600],
  faintText: NEUTRAL_COLORS[400],
  brand: DEFAULT_BRAND_COLOR,
  brandForeground: DEFAULT_BRAND_FOREGROUND,
  brandText: BRAND_COLORS[700],
  link: BRAND_COLORS[700],
  codeBackground: NEUTRAL_COLORS[100],
  quoteBorder: NEUTRAL_COLORS[300],
  fontSans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
} as const
