import { Text, View } from 'react-native'
import { useThemeColors } from '../../lib/theme'
import { Button } from './button'
import { AppIcon, type AppIconProps } from './icon'

export function EmptyState({
  title,
  description,
  iconSf = 'tray',
  iconAndroid = 'mail-open-outline',
  actionLabel,
  onAction
}: {
  title: string
  description: string
  iconSf?: AppIconProps['sf']
  iconAndroid?: AppIconProps['android']
  actionLabel?: string
  onAction?: () => void
}) {
  const colors = useThemeColors()

  return (
    <View className="flex-1 items-center justify-center px-8 py-16 gap-3">
      <View
        className="h-14 w-14 items-center justify-center rounded-2xl bg-muted border border-border"
        style={{ borderCurve: 'continuous' }}
      >
        <AppIcon sf={iconSf} android={iconAndroid} size={26} color={colors.subtleForeground} />
      </View>
      <Text className="text-base font-semibold text-foreground text-center">{title}</Text>
      <Text className="text-sm text-muted-foreground text-center leading-5">{description}</Text>
      {actionLabel && onAction ? (
        <Button
          title={actionLabel}
          variant="secondary"
          size="sm"
          onPress={onAction}
          className="mt-2"
        />
      ) : null}
    </View>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const colors = useThemeColors()

  return (
    <View className="flex-1 items-center justify-center px-8 py-16 gap-3">
      <View
        className="h-14 w-14 items-center justify-center rounded-2xl bg-destructive-subtle border border-destructive/20"
        style={{ borderCurve: 'continuous' }}
      >
        <AppIcon
          sf="exclamationmark.triangle"
          android="alert-circle-outline"
          size={26}
          color={colors.destructive}
        />
      </View>
      <Text className="text-base font-semibold text-foreground text-center">
        Something went wrong
      </Text>
      <Text selectable className="text-sm text-muted-foreground text-center leading-5">
        {message}
      </Text>
      {onRetry ? (
        <Button title="Try again" variant="primary" size="sm" onPress={onRetry} className="mt-2" />
      ) : null}
    </View>
  )
}

export function SkeletonRows({ count = 6 }: { count?: number }) {
  const keys = Array.from({ length: count }, (_, idx) => `skeleton-row-${idx + 1}`)
  return (
    <View className="px-4 py-3 gap-3">
      {keys.map((key) => (
        <View
          key={key}
          className="flex-row items-center gap-3 rounded-xl bg-card border border-border p-3.5"
          style={{ borderCurve: 'continuous' }}
        >
          <View className="h-10 w-10 rounded-full bg-muted" />
          <View className="flex-1 gap-2">
            <View className="h-3.5 w-2/5 rounded bg-muted" />
            <View className="h-3 w-4/5 rounded bg-muted/80" />
          </View>
        </View>
      ))}
    </View>
  )
}
