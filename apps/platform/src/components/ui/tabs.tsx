import { createContext, type ReactNode, useContext, useState } from 'react'
import { cn } from '@/lib/utils'

interface TabsContextValue {
  value: string
  onValueChange: (value: string) => void
}

const TabsContext = createContext<TabsContextValue | null>(null)

function useTabsContext() {
  const ctx = useContext(TabsContext)
  if (!ctx) throw new Error('Tabs components must be rendered inside <Tabs>')
  return ctx
}

export interface TabsProps {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  children: ReactNode
  className?: string
}

export function Tabs({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  children,
  className
}: TabsProps) {
  const [internalValue, setInternalValue] = useState(defaultValue)
  const value = controlledValue ?? internalValue

  function handleChange(next: string) {
    if (controlledValue === undefined) setInternalValue(next)
    onValueChange?.(next)
  }

  return (
    <TabsContext.Provider value={{ value, onValueChange: handleChange }}>
      <div className={cn('space-y-5', className)}>{children}</div>
    </TabsContext.Provider>
  )
}

export function TabsList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-muted/70 p-1',
        className
      )}
    >
      {children}
    </div>
  )
}

export interface TabsTriggerProps {
  value: string
  children: ReactNode
  icon?: ReactNode
  badge?: ReactNode
  className?: string
}

export function TabsTrigger({ value, children, icon, badge, className }: TabsTriggerProps) {
  const { value: activeValue, onValueChange } = useTabsContext()
  const isActive = activeValue === value

  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={() => onValueChange(value)}
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-[background-color,color,box-shadow] duration-150',
        isActive
          ? 'bg-card text-foreground shadow-sm dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
          : 'text-muted-foreground hover:text-foreground',
        className
      )}
    >
      {icon ? (
        <span className={cn(isActive ? 'text-primary-text' : 'text-subtle-foreground')}>
          {icon}
        </span>
      ) : null}
      <span>{children}</span>
      {badge !== undefined ? badge : null}
    </button>
  )
}

export function TabsContent({
  value,
  children,
  className
}: {
  value: string
  children: ReactNode
  className?: string
}) {
  const { value: activeValue } = useTabsContext()
  if (activeValue !== value) return null
  return <div className={cn('space-y-5', className)}>{children}</div>
}
