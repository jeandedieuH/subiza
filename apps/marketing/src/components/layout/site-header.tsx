import { Link } from '@tanstack/react-router'
import { ArrowRight, Menu } from 'lucide-react'
import { useState } from 'react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { CloudLink } from '@/components/layout/cloud-link'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { HEADER_NAV_ITEMS } from '@/content/navigation'
import { getPlatformUrl } from '@/lib/site-config'
import { cn } from '@/lib/utils'

export function SiteHeader() {
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <header className="sticky top-0 z-40 border-b fine-rule bg-background/92 backdrop-blur-md">
      <div className="wrap relative flex h-16 items-center sm:h-20 justify-between gap-4">
        <Link
          to="/"
          aria-label="Subiza home"
          className="inline-flex min-h-11 w-[112px] items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo className="h-[34px] w-[112px] object-contain object-left" />
        </Link>

        <nav
          aria-label="Primary navigation"
          className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 lg:flex"
        >
          {HEADER_NAV_ITEMS.map((item) => (
            <Link
              key={item.label}
              to={item.to}
              activeOptions={{ exact: false }}
              activeProps={{ className: 'bg-accent text-foreground' }}
              inactiveProps={{ className: 'text-muted-foreground hover:bg-accent/70' }}
              className="rounded-full px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={getPlatformUrl('/login')}
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'md' }),
              'hidden sm:inline-flex'
            )}
          >
            Sign in
          </a>
          <CloudLink size="md" className="max-[374px]:hidden" />

          <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
            <DialogTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Open navigation menu"
                className="lg:hidden"
              >
                <Menu aria-hidden="true" className="size-5" />
              </Button>
            </DialogTrigger>
            <DialogContent className="top-4 left-4 right-4 w-auto max-w-none translate-x-0 translate-y-0 p-5 sm:left-auto sm:max-w-md">
              <DialogHeader className="border-b fine-rule pb-4">
                <DialogTitle className="flex items-center">
                  <BrandLogo className="h-[30px] w-[100px] object-contain object-left" />
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Primary navigation menu for Subiza marketing pages
                </DialogDescription>
              </DialogHeader>

              <nav aria-label="Mobile navigation" className="mt-4 flex flex-col gap-1">
                {HEADER_NAV_ITEMS.map((item) => (
                  <Link
                    key={item.label}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    activeProps={{ className: 'bg-accent text-foreground' }}
                    inactiveProps={{ className: 'text-muted-foreground hover:bg-accent/70' }}
                    className="flex min-h-11 items-center justify-between rounded-xl px-3 text-base font-medium transition-colors"
                  >
                    {item.label}
                    <ArrowRight aria-hidden="true" className="size-4 opacity-50" />
                  </Link>
                ))}
              </nav>

              <div className="mt-6 flex flex-col gap-2 border-t fine-rule pt-5">
                <CloudLink size="lg" className="w-full" />
                <a
                  href={getPlatformUrl('/login')}
                  className={cn(buttonVariants({ variant: 'secondary', size: 'lg' }), 'w-full')}
                >
                  Sign in
                </a>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  )
}
