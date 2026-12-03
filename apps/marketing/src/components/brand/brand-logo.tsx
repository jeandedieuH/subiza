import { cn } from '@/lib/utils'

interface BrandMarkProps {
  className?: string | undefined
}

/**
 * Theme-aware Subiza lockup using CSS class visibility (`dark:hidden` / `hidden dark:block`)
 * so static prerendered HTML displays the matching asset immediately without hydration flash.
 */
export function BrandLogo({ className = 'h-6 w-auto' }: BrandMarkProps) {
  return (
    <span className="inline-flex items-center">
      <img
        src="/images/logo-trimmed.png"
        alt="Subiza"
        className={cn(className, 'block dark:hidden')}
      />
      <img
        src="/images/logo-white-trimmed.png"
        alt="Subiza"
        className={cn(className, 'hidden dark:block')}
      />
    </span>
  )
}

export function BrandIcon({ className = 'h-6 w-6' }: BrandMarkProps) {
  return <img src="/images/icon-trimmed.png" alt="Subiza" className={cn(className, 'shrink-0')} />
}
