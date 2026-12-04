import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PageShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background',
        className
      )}
    >
      {children}
    </main>
  )
}

export interface PageHeaderProps {
  title: string
  description?: ReactNode
  badge?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({ title, description, badge, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'glass-surface flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-border/80 px-6 py-3.5 min-h-14',
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h1 className="truncate text-sm font-semibold tracking-tight text-foreground sm:text-base">
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  )
}

const MAX_WIDTH_CLASSES = {
  md: 'max-w-3xl',
  lg: 'max-w-5xl',
  xl: 'max-w-7xl',
  full: 'max-w-none'
} as const

export interface PageContentProps {
  children: ReactNode
  maxWidth?: keyof typeof MAX_WIDTH_CLASSES
  className?: string
}

export function PageContent({ children, maxWidth = 'xl', className }: PageContentProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
      <div className={cn('mx-auto space-y-6', MAX_WIDTH_CLASSES[maxWidth], className)}>
        {children}
      </div>
    </div>
  )
}

export interface StatCardProps {
  label: string
  value: string
  detail?: string
  icon?: ReactNode
  accent?: boolean
  className?: string
}

export function StatCard({ label, value, detail, icon, accent = false, className }: StatCardProps) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border bg-card p-4 surface-elevated',
        accent ? 'border-primary/35' : 'border-border/80',
        className
      )}
    >
      {accent ? (
        <div
          aria-hidden="true"
          className="gold-hairline pointer-events-none absolute inset-x-0 top-0 h-px"
        />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
          {label}
        </p>
        {icon ? <span className="text-subtle-foreground">{icon}</span> : null}
      </div>
      <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
        {value}
      </p>
      {detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}
    </div>
  )
}

export interface SectionCardProps {
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className
}: SectionCardProps) {
  return (
    <section
      className={cn(
        'rounded-xl border border-border/80 bg-card text-card-foreground surface-elevated',
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="shrink-0">{actions}</div> : null}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}
