import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SectionShellProps {
  id?: string | undefined
  eyebrow?: string | undefined
  title?: string | undefined
  description?: string | undefined
  align?: 'center' | 'left' | undefined
  withGrid?: boolean | undefined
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
  withGrid = false,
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
        'relative py-16 sm:py-24 scroll-mt-28',
        withTopBorder && 'border-t border-border/80',
        className
      )}
    >
      {withGrid ? (
        <div
          aria-hidden="true"
          className="surface-grid pointer-events-none absolute inset-0 opacity-45 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_40%,#000_40%,transparent_100%)]"
        />
      ) : null}

      <div className={cn('relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8', containerClassName)}>
        {eyebrow || title || description ? (
          <div
            className={cn(
              'mb-10 sm:mb-14',
              isCentered ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'
            )}
          >
            {eyebrow ? (
              <p className="mb-3 font-mono text-xs font-medium tracking-[0.12em] uppercase text-primary-text">
                {eyebrow}
              </p>
            ) : null}
            {title ? (
              <h2 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-4xl sm:leading-[1.14]">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-3.5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                {description}
              </p>
            ) : null}
          </div>
        ) : null}

        {children}
      </div>
    </section>
  )
}
