import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'info' | 'destructive' | undefined
}

const TONE_CLASSES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  accent: 'bg-primary-subtle text-primary-text border-primary/30',
  success: 'bg-success-subtle text-success border-success/30',
  warning: 'bg-warning-subtle text-warning border-warning/30',
  info: 'bg-info-subtle text-info border-info/30',
  destructive: 'bg-destructive-subtle text-destructive border-destructive/30'
}

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono type-caption font-medium',
        TONE_CLASSES[tone],
        className
      )}
      {...props}
    />
  )
}
