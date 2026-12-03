import type { DeploymentMode } from '@subiza/shared'
import { Moon, ShieldCheck, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { AuthShowcasePanel, type AuthVariant } from './auth-showcase-panel'

export interface AuthShellProps {
  variant: AuthVariant
  deploymentMode?: DeploymentMode | undefined
  maxWidth?: 'sm' | 'md' | undefined
  headerIcon?: ReactNode | undefined
  title: string
  description?: ReactNode | undefined
  headerBadge?: ReactNode | undefined
  footer?: ReactNode | undefined
  children: ReactNode
}

function getMobileModeLabel(deploymentMode?: DeploymentMode): string | null {
  if (deploymentMode === 'cloud') return 'CLOUD'
  if (deploymentMode === 'self-hosted') return 'SELF-HOSTED'
  return null
}

/**
 * Shared responsive split layout for all pre-app authentication, invitation,
 * email verification, and first-run setup views.
 */
export function AuthShell({
  variant,
  deploymentMode,
  maxWidth = 'sm',
  headerIcon,
  title,
  description,
  headerBadge,
  footer,
  children
}: AuthShellProps) {
  const toggleTheme = useUiStore((state) => state.toggleTheme)
  const mobileMode = getMobileModeLabel(deploymentMode)

  return (
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
      <AuthShowcasePanel variant={variant} deploymentMode={deploymentMode} />

      <div className="relative flex min-h-screen flex-col overflow-hidden">
        {/* Subtle gold aura on mobile / form column */}
        <div
          aria-hidden="true"
          className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-72 opacity-80 lg:opacity-45"
        />

        {/* Top utility bar with mobile brand lockup and universal theme switcher */}
        <header className="relative z-10 flex items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-6">
          <div className="flex items-center gap-2.5 lg:hidden">
            <BrandLogo className="h-6 w-auto" />
          </div>
          <div className="hidden lg:block" />

          <div className="flex items-center gap-2">
            {mobileMode && (
              <Badge tone="neutral" className="lg:hidden">
                {mobileMode}
              </Badge>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title="Toggle color theme"
              className="rounded-lg border border-border/70 bg-card/60 backdrop-blur-sm hover:border-border"
            >
              <Sun className="hidden h-4 w-4 dark:block" />
              <Moon className="block h-4 w-4 dark:hidden" />
            </Button>
          </div>
        </header>

        {/* Centered auth card */}
        <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
          <div
            className={cn(
              'auth-fade-up w-full space-y-5',
              maxWidth === 'md' ? 'max-w-[460px]' : 'max-w-[410px]'
            )}
          >
            <div className="relative overflow-hidden rounded-2xl border border-border/85 bg-card/95 p-6 shadow-lg backdrop-blur-sm sm:p-8">
              {/* Signature metallic gold top hairline */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent"
              />

              <div className="mb-6 space-y-2">
                {headerIcon && <div className="mb-3">{headerIcon}</div>}
                <div className="flex items-center justify-between gap-3">
                  <h1 className="text-xl font-semibold tracking-[-0.025em] text-foreground">
                    {title}
                  </h1>
                  {headerBadge}
                </div>
                {description && (
                  <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
                )}
              </div>

              {children}
            </div>

            {footer && <div className="text-center text-xs text-muted-foreground">{footer}</div>}

            <p className="flex items-center justify-center gap-1.5 font-mono type-caption text-subtle-foreground">
              <ShieldCheck className="h-3 w-3 text-primary-text" aria-hidden="true" />
              <span>Encrypted with Argon2id · Session cookies HTTP-only</span>
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}
