import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface AvatarProps {
  name?: string | null
  size?: 'xs' | 'sm' | 'md' | 'lg'
  tone?: 'neutral' | 'gold' | 'info' | 'success'
  status?: 'online' | 'away' | 'offline'
  icon?: ReactNode
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-5 w-5 text-[9px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-10 w-10 text-sm'
}

const TONE_PALETTE = [
  'bg-primary-subtle text-primary-text border-primary/25',
  'bg-info-subtle text-info border-info/25',
  'bg-success-subtle text-success border-success/25',
  'bg-warning-subtle text-warning border-warning/25',
  'bg-accent text-foreground border-border'
] as const

function getInitials(name?: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0]?.[0] ?? ''
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : ''
  return `${first}${second}`.toUpperCase() || '?'
}

function getToneIndex(name?: string | null): number {
  if (!name) return 4
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % TONE_PALETTE.length
  }
  return Math.abs(hash) % TONE_PALETTE.length
}

export function Avatar({ name, size = 'md', tone, status, icon, className }: AvatarProps) {
  const toneClass =
    tone === 'gold'
      ? TONE_PALETTE[0]
      : tone === 'info'
        ? TONE_PALETTE[1]
        : tone === 'success'
          ? TONE_PALETTE[2]
          : tone === 'neutral'
            ? TONE_PALETTE[4]
            : TONE_PALETTE[getToneIndex(name)]

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full border font-semibold select-none',
        SIZE_CLASSES[size],
        toneClass,
        className
      )}
    >
      {icon ?? getInitials(name)}
      {status ? (
        <span
          className={cn(
            'absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-card',
            status === 'online'
              ? 'bg-success'
              : status === 'away'
                ? 'bg-warning'
                : 'bg-subtle-foreground'
          )}
        />
      ) : null}
    </span>
  )
}
