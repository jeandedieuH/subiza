import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function NotFoundPage() {
  return (
    <div className="py-20 sm:py-28">
      <div className="wrap max-w-3xl">
        <div className="relative overflow-hidden rounded-[36px] border fine-rule bg-accent/55 p-8 dark:bg-accent/25 sm:p-12">
          <svg
            aria-hidden="true"
            viewBox="0 0 240 20"
            className="absolute -top-1 right-8 h-12 w-56 rotate-2 fill-primary/75"
          >
            <path d="M1 14Q89 -5 238 7Q244 10 232 12Q111 7 6 20Z" />
          </svg>
          <p className="text-sm font-semibold text-primary-text">404</p>
          <h1 className="section-title mt-4">We couldn’t find that page.</h1>
          <p className="lede mt-4 max-w-xl">
            The link may have moved, or the address may have a small mistake. These pages are good
            places to continue.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <Link to="/" className={cn(buttonVariants(), 'justify-between')}>
              Home
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link
              to="/features"
              className={cn(buttonVariants({ variant: 'secondary' }), 'justify-between')}
            >
              Explore features
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link
              to="/pricing"
              className={cn(buttonVariants({ variant: 'secondary' }), 'justify-between')}
            >
              Compare pricing
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
            <Link
              to="/self-hosted"
              className={cn(buttonVariants({ variant: 'secondary' }), 'justify-between')}
            >
              Self-hosting
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
