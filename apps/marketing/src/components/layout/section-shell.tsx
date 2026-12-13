import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SectionShellProps {
  id?: string | undefined
  eyebrow?: string | undefined
  title?: string | undefined
  description?: string | undefined
  align?: 'center' | 'left' | undefined
  withTopBorder?: boolean | undefined
  className?: string | undefined
  containerClassName?: string | undefined
  children: ReactNode
}

export function SectionShell({
  id,
  eyebrow,
  title,
  description,
  align = 'left',
  withTopBorder = false,
  className,
  containerClassName,
  children
}: SectionShellProps) {
  const isCentered = align === 'center'

  return (
    <section
      id={id}
      className={cn(
        'scroll-mt-10 py-16 sm:py-24',
        withTopBorder && 'border-t fine-rule',
        className
      )}
    >
      <div className={cn('wrap', containerClassName)}>
        {eyebrow || title || description ? (
          <div
            className={cn(
              'mb-10 sm:mb-14',
              isCentered ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'
            )}
          >
            {eyebrow ? (
              <p className="mb-3 text-sm font-semibold text-primary-text">{eyebrow}</p>
            ) : null}
            {title ? <h2 className="section-title text-foreground">{title}</h2> : null}
            {description ? <p className="lede mt-4">{description}</p> : null}
          </div>
        ) : null}
        {children}
      </div>
    </section>
  )
}
