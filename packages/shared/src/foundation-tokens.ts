/** Motion and radius primitives shared by the platform and embeddable widget. */

export const RADIUS_TOKENS = {
  sm: '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
  '2xl': '16px',
  pill: '9999px'
} as const

export const MOTION_TOKENS = {
  durationFast: '120ms',
  durationBase: '180ms',
  durationSlow: '280ms',
  easeOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
  easeInOut: 'cubic-bezier(0.4, 0, 0.2, 1)'
} as const
