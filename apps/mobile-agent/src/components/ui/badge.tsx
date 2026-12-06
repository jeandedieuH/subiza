import { Text, View } from 'react-native'
import { cn } from '../../lib/cn'

export type BadgeTone =
  | 'default'
  | 'primary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'info'
  | 'muted'

export interface BadgeProps {
  label: string
  tone?: BadgeTone
  dotColor?: string
  className?: string
  textClassName?: string
}

const toneBg: Record<BadgeTone, string> = {
  default: 'bg-secondary border border-border',
  primary: 'bg-primary-subtle border border-primary/30',
  success: 'bg-success-subtle',
  warning: 'bg-warning-subtle',
  destructive: 'bg-destructive-subtle',
  info: 'bg-info-subtle',
  muted: 'bg-muted'
}

const toneText: Record<BadgeTone, string> = {
  default: 'text-secondary-foreground',
  primary: 'text-primary-text',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
  info: 'text-info',
  muted: 'text-muted-foreground'
}

/** Compact pill badge mapped strictly to Subiza semantic token scales. */
export function Badge({ label, tone = 'default', dotColor, className, textClassName }: BadgeProps) {
  return (
    <View
      className={cn(
        'flex-row items-center gap-1.5 rounded-full px-2 py-0.5 self-start',
        toneBg[tone],
        className
      )}
    >
      {dotColor ? (
        <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
      ) : null}
      <Text
        numberOfLines={1}
        className={cn('text-[11px] font-medium leading-4', toneText[tone], textClassName)}
        style={{ fontVariant: ['tabular-nums'] }}
      >
        {label}
      </Text>
    </View>
  )
}
