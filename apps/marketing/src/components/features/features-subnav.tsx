import { useEffect, useState } from 'react'
import { FEATURE_SECTIONS_NAV } from '@/content/features'
import { cn } from '@/lib/utils'

export function FeaturesSubnav() {
  const [activeId, setActiveId] = useState<string>('inbox')

  useEffect(() => {
    const sections = FEATURE_SECTIONS_NAV.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => el !== null
    )
    if (sections.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const first = visible[0]
        if (first?.target.id) {
          setActiveId(first.target.id)
        }
      },
      { rootMargin: '-120px 0px -55% 0px', threshold: 0.05 }
    )

    for (const section of sections) {
      observer.observe(section)
    }

    return () => observer.disconnect()
  }, [])

  return (
    <nav
      aria-label="Feature sections"
      className="sticky top-16 z-30 border-b border-border/80 bg-background sm:top-20"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6 lg:px-8">
        {FEATURE_SECTIONS_NAV.map((item) => {
          const isActive = activeId === item.id
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => setActiveId(item.id)}
              className={cn(
                'shrink-0 rounded-full border px-3.5 py-2 text-sm transition-colors whitespace-nowrap',
                isActive
                  ? 'border-primary/40 bg-primary-subtle text-primary-text font-medium'
                  : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              {item.label}
            </a>
          )
        })}
      </div>
    </nav>
  )
}
