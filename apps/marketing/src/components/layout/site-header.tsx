import { Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, Menu, Moon, Sun, Terminal } from 'lucide-react'
import { useState } from 'react'
import { BrandLogo } from '@/components/brand/brand-logo'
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
import { getPlatformUrl, siteConfig } from '@/lib/site-config'
import { cn } from '@/lib/utils'
import { useThemeStore } from '@/stores/theme-store'

function GitHubMark({ className }: { className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn('h-4 w-4', className)}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  )
}

export function SiteHeader() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)

  return (
    <header className="glass-nav sticky top-0 z-40 h-16 border-b border-border/80">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          to="/"
          aria-label="Subiza Home"
          className="inline-flex shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo className="h-6 w-auto" />
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
          {HEADER_NAV_ITEMS.map((item) => {
            if (item.to) {
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  activeProps={{
                    className: 'bg-accent/80 text-foreground'
                  }}
                  inactiveProps={{
                    className: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.label}
                </Link>
              )
            }

            const isGitHub = item.label === 'GitHub'
            return (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isGitHub ? <GitHubMark className="h-3.5 w-3.5" /> : null}
                <span>{item.label}</span>
                {item.external ? (
                  <ArrowUpRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                ) : null}
              </a>
            )
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            title="Toggle color theme"
            className="h-9 w-9 rounded-md border border-transparent hover:border-border"
          >
            <Sun className="hidden h-4 w-4 dark:block" />
            <Moon className="block h-4 w-4 dark:hidden" />
          </Button>

          <a
            href={getPlatformUrl('/login')}
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'sm' }),
              'hidden sm:inline-flex'
            )}
          >
            Sign in
          </a>

          <a
            href={getPlatformUrl('/signup')}
            className={cn(
              buttonVariants({ variant: 'primary', size: 'sm' }),
              'hidden sm:inline-flex'
            )}
          >
            Start Free
            <ArrowRight className="h-3.5 w-3.5" />
          </a>

          <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
            <DialogTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Open navigation menu"
                className="md:hidden"
              >
                <Menu className="h-4 w-4" />
              </Button>
            </DialogTrigger>
            <DialogContent className="top-4 left-4 right-4 w-auto max-w-none translate-x-0 translate-y-0 p-5 sm:max-w-md sm:left-auto">
              <DialogHeader className="pb-4 border-b border-border">
                <DialogTitle className="flex items-center gap-2">
                  <BrandLogo className="h-5 w-auto" />
                </DialogTitle>
                <DialogDescription className="sr-only">
                  Primary navigation menu for Subiza Cloud and Self-Hosted
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 flex flex-col gap-1">
                {HEADER_NAV_ITEMS.map((item) => {
                  if (item.to) {
                    return (
                      <Link
                        key={item.label}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        activeProps={{ className: 'bg-accent text-foreground' }}
                        inactiveProps={{ className: 'text-muted-foreground hover:bg-accent/50' }}
                        className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors"
                      >
                        {item.label}
                        <ArrowRight className="h-4 w-4 opacity-50" />
                      </Link>
                    )
                  }

                  return (
                    <a
                      key={item.label}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                    >
                      {item.label}
                      <ArrowUpRight className="h-4 w-4 opacity-60" />
                    </a>
                  )
                })}
              </div>

              <div className="mt-6 flex flex-col gap-2.5 border-t border-border pt-5">
                <a
                  href={getPlatformUrl('/signup')}
                  className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'w-full')}
                >
                  Start Free on Cloud
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href={getPlatformUrl('/login')}
                  className={cn(buttonVariants({ variant: 'secondary', size: 'md' }), 'w-full')}
                >
                  Sign in to Platform
                </a>
                <a
                  href={siteConfig.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: 'outline', size: 'md' }), 'w-full')}
                >
                  <Terminal className="h-4 w-4" />
                  Self-Host (Docker)
                </a>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  )
}
