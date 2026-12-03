import type { ComponentPropsWithRef } from 'react'
import { cn } from '@/lib/utils'

export interface TextareaProps extends ComponentPropsWithRef<'textarea'> {
  mono?: boolean
}

export function Textarea({ className, mono = false, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        'flex min-h-24 w-full rounded-lg border border-input/90 bg-background/80 px-3 py-2 text-xs text-foreground transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-subtle-foreground hover:border-subtle-foreground/50 focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
        mono ? 'font-mono leading-relaxed' : 'leading-relaxed',
        className
      )}
      {...props}
    />
  )
}
