import { AlertCircle, CheckCircle2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface AuthAlertProps {
  tone: 'error' | 'success'
  message: string
  action?: ReactNode | undefined
  className?: string | undefined
}

/**
 * Compact semantic feedback banner used across authentication and setup flows.
 */
export function AuthAlert({ tone, message, action, className }: AuthAlertProps) {
  const isError = tone === 'error'
  const Icon = isError ? AlertCircle : CheckCircle2

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs leading-relaxed',
        isError
          ? 'border-destructive/30 bg-destructive-subtle text-destructive'
          : 'border-success/30 bg-success-subtle text-success',
        className
      )}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p>{message}</p>
        {action}
      </div>
    </div>
  )
}
