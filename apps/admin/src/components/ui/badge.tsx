import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'info' | 'destructive'
  dot?: boolean
  pill?: boolean
}

const TONE_CLASSES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-muted/80 text-muted-foreground border-border/80',
  accent: 'bg-primary-subtle text-primary-text border-primary/30',
  success: 'bg-success-subtle text-success border-success/30',
  warning: 'bg-warning-subtle text-warning border-warning/30',
  info: 'bg-info-subtle text-info border-info/30',
  destructive: 'bg-destructive-subtle text-destructive border-destructive/30'
}

const DOT_CLASSES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-subtle-foreground',
  accent: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  info: 'bg-info',
  destructive: 'bg-destructive'
}

export function Badge({
  className,
  tone = 'neutral',
  dot = false,
  pill = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 border px-2 py-0.5 type-caption font-medium tracking-tight',
        pill ? 'rounded-full font-sans' : 'rounded-md font-mono',
        TONE_CLASSES[tone],
        className
      )}
      {...props}
    >
      {dot ? <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', DOT_CLASSES[tone])} /> : null}
      {children}
    </span>
  )
}
