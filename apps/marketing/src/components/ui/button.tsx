import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold tracking-[-0.01em] transition-all duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:translate-y-px',
  {
    variants: {
      variant: {
        primary:
          'bg-primary px-5 text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_20px_-12px_rgb(152_105_0/0.55)] hover:-translate-y-0.5 hover:bg-primary-hover active:bg-primary-active',
        secondary:
          'border border-border bg-secondary px-5 text-secondary-foreground hover:-translate-y-0.5 hover:bg-accent',
        outline:
          'border border-border bg-transparent px-5 text-foreground hover:-translate-y-0.5 hover:bg-accent',
        ghost: 'px-4 text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      },
      size: {
        sm: 'min-h-9 px-3.5 text-xs',
        md: 'min-h-11 px-5 text-sm',
        lg: 'min-h-[52px] px-6 text-[15px]',
        icon: 'min-h-11 w-11 p-0'
      }
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md'
    }
  }
)

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
}
