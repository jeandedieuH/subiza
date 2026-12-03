import type { ComponentPropsWithRef } from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends ComponentPropsWithRef<'input'> {}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground transition-colors placeholder:text-subtle-foreground hover:border-subtle-foreground/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
}
