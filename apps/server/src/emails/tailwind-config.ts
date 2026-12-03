import { pixelBasedPreset, type TailwindConfig } from 'react-email'

/**
 * Tailwind 4 emits rem-based utilities by default, but rem support is inconsistent
 * across email clients. React Email's pixel preset keeps generated utility styles
 * in the px units those clients handle reliably.
 */
export const emailTailwindConfig = {
  presets: [pixelBasedPreset]
} satisfies TailwindConfig
