import { useLingui } from '@lingui/react/macro'
import { ArrowRight, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { type AuthStep, AuthStepIndicator } from './auth-step-indicator'

export interface AuthShellProps {
  maxWidth?: 'sm' | 'md' | undefined
  align?: 'left' | 'center' | undefined
  topAction?: ReactNode | undefined
  steps?: AuthStep[] | undefined
  headerIcon?: ReactNode | undefined
  title: string
  headerBadge?: ReactNode | undefined
  description?: ReactNode | undefined
  nextStepHint?: ReactNode | undefined
  footer?: ReactNode | undefined
  children: ReactNode
}

/**
 * Ultra-clean centered layout for pre-app authentication, verification,
 * invitation acceptance, first-run setup, and workspace onboarding.
 */
export function AuthShell({
  maxWidth = 'sm',
  align = 'left',
  topAction,
  steps,
  headerIcon,
  title,
  headerBadge,
  description,
  nextStepHint,
  footer,
  children
}: AuthShellProps) {
  const { t } = useLingui()
  const toggleTheme = useUiStore((state) => state.toggleTheme)
  const isCentered = align === 'center'
  const toggleThemeLabel = t`Toggle color theme`

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Subtle radial gold ambient spotlight */}
      <div
        aria-hidden="true"
        className="gold-aura pointer-events-none absolute inset-x-0 top-0 h-80 opacity-65"
      />

      {/* Minimal top utility header */}
      <header className="relative z-10 flex items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-6">
        <BrandLogo className="h-6 w-auto" />

        <div className="flex items-center gap-2">
          {topAction}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={toggleThemeLabel}
            title={toggleThemeLabel}
            className="rounded-lg"
          >
            <Sun className="hidden h-4 w-4 dark:block" />
            <Moon className="block h-4 w-4 dark:hidden" />
          </Button>
        </div>
      </header>

      {/* Frameless centered focus canvas */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-8 sm:px-6">
        <div
          className={cn(
            'auth-fade-up w-full space-y-6',
            maxWidth === 'md' ? 'max-w-[430px]' : 'max-w-[380px]'
          )}
        >
          {steps && steps.length > 0 && <AuthStepIndicator steps={steps} align={align} />}

          <div className={cn('space-y-2', isCentered && 'text-center')}>
            {headerIcon && (
              <div className={cn('mb-3 flex', isCentered ? 'justify-center' : 'justify-start')}>
                {headerIcon}
              </div>
            )}
            <div
              className={cn(
                'flex items-center gap-2.5',
                isCentered ? 'justify-center' : 'justify-between'
              )}
            >
              <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">{title}</h1>
              {headerBadge}
            </div>
            {description && (
              <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            )}
          </div>

          {children}

          {nextStepHint && (
            <div className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <ArrowRight
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-text"
                aria-hidden="true"
              />
              <span>{nextStepHint}</span>
            </div>
          )}

          {footer && <div className="text-center text-xs text-muted-foreground">{footer}</div>}
        </div>
      </main>
    </div>
  )
}
