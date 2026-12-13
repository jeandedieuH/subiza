import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Moon, Sun } from 'lucide-react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Button } from '@/components/ui/button'
import { FOOTER_COLUMNS } from '@/content/navigation'
import { siteConfig } from '@/lib/site-config'
import { useModalStore } from '@/stores/modal-store'
import { useThemeStore } from '@/stores/theme-store'

export function SiteFooter() {
  const openContactModal = useModalStore((state) => state.openContactModal)
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)

  return (
    <footer className="border-t fine-rule bg-secondary/65">
      <div className="wrap py-14 sm:py-16">
        <div className="grid gap-10 lg:grid-cols-[1.1fr_2fr]">
          <div>
            <Link
              to="/"
              aria-label="Subiza home"
              className="inline-flex min-h-11 items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BrandLogo className="h-[34px] w-[112px] object-contain object-left" />
            </Link>
            <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
              Subiza brings customer conversations into one shared inbox, with Cloud and self-hosted
              options for teams that want control without per-agent pricing.
            </p>
            <Button
              variant="secondary"
              size="md"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="mt-6"
            >
              {theme === 'dark' ? (
                <Sun aria-hidden="true" className="size-4" />
              ) : (
                <Moon aria-hidden="true" className="size-4" />
              )}
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {FOOTER_COLUMNS.map((column) => (
              <nav key={column.heading} aria-label={`${column.heading} links`}>
                <h2 className="text-sm font-semibold text-foreground">{column.heading}</h2>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((item) => {
                    if (item.action === 'contact') {
                      return (
                        <li key={item.label}>
                          <button
                            type="button"
                            onClick={() => openContactModal({ source: 'footer' })}
                            className="min-h-8 text-left text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                          >
                            {item.label}
                          </button>
                        </li>
                      )
                    }

                    if (item.to) {
                      return (
                        <li key={item.label}>
                          <Link
                            to={item.to}
                            {...(item.hash ? { hash: item.hash } : {})}
                            className="text-sm leading-8 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {item.label}
                          </Link>
                        </li>
                      )
                    }

                    return (
                      <li key={item.label}>
                        <a
                          href={item.href}
                          target={item.external ? '_blank' : undefined}
                          rel={item.external ? 'noopener noreferrer' : undefined}
                          className="group inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span>{item.label}</span>
                          {item.external ? (
                            <ArrowUpRight aria-hidden="true" className="size-3 opacity-60" />
                          ) : null}
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col justify-between gap-3 border-t fine-rule pt-7 text-sm text-subtle-foreground sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} Subiza. Apache-2.0 core and Subiza Cloud.</p>
          <p>
            {' '}
            <a
              href={siteConfig.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
            >
              Open source on GitHub
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
