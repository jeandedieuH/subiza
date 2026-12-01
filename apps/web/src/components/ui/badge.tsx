import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'accent' | 'success'
}

const TONE_CLASSES: Record<NonNullable<BadgeProps['tone']>, string> = {
  neutral: 'bg-bg-elevated text-text-secondary border-border-hairline',
  accent: 'bg-accent-primary/15 text-accent-primary border-accent-primary/30',
  success: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
}

export function Badge({ className, tone = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium',
        TONE_CLASSES[tone],
        className
      )}
      {...props}
    />
  )
}
