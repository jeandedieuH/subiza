import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function CloudLink({
  size = 'lg',
  className,
  variant = 'primary'
}: {
  size?: 'md' | 'lg'
  className?: string | undefined
  variant?: 'primary' | 'secondary' | undefined
}) {
  return (
    <a
      href={getPlatformUrl('/signup')}
      className={cn(buttonVariants({ size, variant }), className)}
    >
      {siteConfig.signupEnabled ? 'Try Cloud free' : 'Sign in to Subiza'}
      <ArrowRight aria-hidden="true" className="size-4" />
    </a>
  )
}
