import { Link } from '@tanstack/react-router'
import { ArrowLeft, Compass } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function NotFoundPage() {
  return (
    <div className="relative flex min-h-[70vh] items-center justify-center px-4 py-20">
      <div
        aria-hidden="true"
        className="surface-grid pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,#000_30%,transparent_100%)]"
      />
      <div className="relative w-full max-w-lg rounded-2xl border border-border bg-card p-8 text-center shadow-lg sm:p-10">
        <Badge tone="accent" className="mb-4">
          404 {'//'} ROUTE_NOT_FOUND
        </Badge>
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
          This route does not exist
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          The page you requested may have moved or never existed. Jump back to Subiza overview or
          explore the platform capabilities.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className={cn(buttonVariants({ variant: 'primary', size: 'md' }))}>
            <ArrowLeft className="h-4 w-4" />
            Back to Home
          </Link>
          <Link to="/features" className={cn(buttonVariants({ variant: 'secondary', size: 'md' }))}>
            <Compass className="h-4 w-4" />
            Explore Features
          </Link>
        </div>
      </div>
    </div>
  )
}
