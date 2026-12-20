import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { Check, Eye, EyeOff, Lock } from 'lucide-react'
import { type ComponentPropsWithRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface PasswordInputProps extends Omit<ComponentPropsWithRef<'input'>, 'type'> {
  showStrength?: boolean | undefined
  strengthValue?: string | undefined
  leadingIcon?: boolean | undefined
}

interface StrengthMeta {
  score: 1 | 2 | 3 | 4
  label: MessageDescriptor
  textClass: string
  barClass: string
}

/**
 * Evaluates password complexity across minimum length (10 chars), mixed case,
 * digits, and special characters or extended length (14+ chars).
 */
function evaluateStrength(value: string): StrengthMeta {
  if (value.length < 10) {
    return {
      score: 1,
      label: msg({
        message: 'Too short',
        comment: 'Password strength label for passwords under 10 characters'
      }),
      textClass: 'text-destructive',
      barClass: 'bg-destructive'
    }
  }

  let checks = 1
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) checks += 1
  if (/\d/.test(value)) checks += 1
  if (/[^a-zA-Z0-9]/.test(value) || value.length >= 14) checks += 1

  if (checks <= 2) {
    return {
      score: 2,
      label: msg({
        message: 'Fair',
        comment: 'Password strength rating: weak-to-moderate'
      }),
      textClass: 'text-warning',
      barClass: 'bg-warning'
    }
  }
  if (checks === 3) {
    return {
      score: 3,
      label: msg({
        message: 'Good',
        comment: 'Password strength rating: acceptable'
      }),
      textClass: 'text-primary-text',
      barClass: 'bg-primary'
    }
  }
  return {
    score: 4,
    label: msg({
      message: 'Strong',
      comment: 'Password strength rating: high complexity'
    }),
    textClass: 'text-success',
    barClass: 'bg-success'
  }
}

export function PasswordInput({
  className,
  showStrength = false,
  strengthValue = '',
  leadingIcon = false,
  ...props
}: PasswordInputProps) {
  const { t } = useLingui()
  const [isVisible, setIsVisible] = useState(false)
  const strength = showStrength && strengthValue.length > 0 ? evaluateStrength(strengthValue) : null
  const meetsMinLength = strengthValue.length >= 10

  return (
    <div className="space-y-2">
      <div className="relative">
        {leadingIcon && (
          <Lock
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle-foreground"
            aria-hidden="true"
          />
        )}
        <Input
          type={isVisible ? 'text' : 'password'}
          className={cn(
            'h-10 rounded-lg bg-card/80 pe-10',
            leadingIcon ? 'ps-9' : 'px-3.5',
            className
          )}
          {...props}
        />
        <button
          type="button"
          onClick={() => setIsVisible((prev) => !prev)}
          aria-label={isVisible ? t`Hide password` : t`Show password`}
          className="absolute end-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          {isVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>

      {strength && (
        <div className="space-y-1">
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {([1, 2, 3, 4] as const).map((segment) => (
              <span
                key={segment}
                className={cn(
                  'h-1 rounded-full transition-colors',
                  segment <= strength.score ? strength.barClass : 'bg-border'
                )}
              />
            ))}
          </div>
          <div className="flex items-center justify-between font-mono type-caption">
            <span className={strength.textClass}>{t(strength.label)}</span>
            <span
              className={cn(
                'inline-flex items-center gap-1',
                meetsMinLength ? 'text-success' : 'text-subtle-foreground'
              )}
            >
              {meetsMinLength && <Check className="h-3 w-3" aria-hidden="true" />}
              <span>
                <Trans>10+ chars</Trans>
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
