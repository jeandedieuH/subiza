import { useLingui } from '@lingui/react/macro'
import { Check, ChevronRight } from 'lucide-react'
import { Fragment } from 'react'
import { cn } from '@/lib/utils'

export interface AuthStep {
  label: string
  status: 'complete' | 'current' | 'upcoming'
}

export interface AuthStepIndicatorProps {
  steps: AuthStep[]
  align?: 'left' | 'center' | undefined
}

/**
 * Quiet horizontal progress trail showing completed, current, and upcoming
 * milestones across multi-step auth and onboarding flows.
 */
export function AuthStepIndicator({ steps, align = 'left' }: AuthStepIndicatorProps) {
  const { t } = useLingui()
  if (steps.length === 0) return null

  return (
    <nav
      aria-label={t({
        message: 'Progress',
        comment: 'ARIA label for the multi-step onboarding progress trail navigation'
      })}
      className={cn(
        'flex flex-wrap items-center gap-1.5 font-mono type-caption',
        align === 'center' ? 'justify-center' : 'justify-start'
      )}
    >
      {steps.map((step, index) => (
        <Fragment key={step.label}>
          {index > 0 && (
            <ChevronRight className="h-3 w-3 shrink-0 text-border" aria-hidden="true" />
          )}
          <span
            aria-current={step.status === 'current' ? 'step' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5',
              step.status === 'current' && 'font-medium text-foreground',
              step.status === 'complete' && 'text-muted-foreground',
              step.status === 'upcoming' && 'text-subtle-foreground'
            )}
          >
            {step.status === 'complete' ? (
              <Check className="h-3 w-3 text-success" aria-hidden="true" />
            ) : step.status === 'current' ? (
              <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-border" aria-hidden="true" />
            )}
            <span>{step.label}</span>
          </span>
        </Fragment>
      ))}
    </nav>
  )
}
