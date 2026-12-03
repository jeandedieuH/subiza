import type { ComponentPropsWithRef } from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends ComponentPropsWithRef<'input'> {}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        'flex h-9 w-full rounded-lg border border-input/90 bg-background/80 px-3 py-1.5 text-xs text-foreground transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-subtle-foreground hover:border-subtle-foreground/50 focus-visible:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
}
