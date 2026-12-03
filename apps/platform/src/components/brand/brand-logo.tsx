import { useUiStore } from '@/stores/ui-store'

interface BrandMarkProps {
  className?: string
}

/**
 * Full Subiza lockup (gold-bars icon + wordmark). The wordmark color is baked
 * into the PNG artwork, so the asset is swapped per active theme — white text
 * on dark, black text on light. Uses the trimmed derivatives in public/images
 * (generated from the original brand assets, which carry large built-in
 * clearspace padding that renders too small in compact UI slots).
 */
export function BrandLogo({ className = 'h-7' }: BrandMarkProps) {
  const theme = useUiStore((state) => state.theme)
  return (
    <img
      src={theme === 'dark' ? '/images/logo-white-trimmed.png' : '/images/logo-trimmed.png'}
      alt="Subiza"
      className={className}
    />
  )
}

/**
 * Standalone gold-bars icon. Theme-independent (no baked-in text), so the same
 * asset works on both dark and light surfaces.
 */
export function BrandIcon({ className = 'h-7 w-7' }: BrandMarkProps) {
  return <img src="/images/icon-trimmed.png" alt="Subiza" className={className} />
}
