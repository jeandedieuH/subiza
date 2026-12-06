import * as Haptics from 'expo-haptics'
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  Text,
  type ViewStyle
} from 'react-native'
import { cn } from '../../lib/cn'
import { useThemeColors } from '../../lib/theme'

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends Omit<PressableProps, 'style'> {
  title: string
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: React.ReactNode
  className?: string
  textClassName?: string
  style?: ViewStyle
}

const variantContainerClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary',
  secondary: 'bg-secondary',
  outline: 'bg-transparent border border-border',
  ghost: 'bg-transparent',
  destructive: 'bg-destructive'
}

const variantTextClasses: Record<ButtonVariant, string> = {
  primary: 'text-primary-foreground',
  secondary: 'text-secondary-foreground',
  outline: 'text-foreground',
  ghost: 'text-foreground',
  destructive: 'text-destructive-foreground'
}

const sizeClasses: Record<ButtonSize, { container: string; text: string }> = {
  sm: { container: 'px-3 py-2 rounded-md min-h-9', text: 'text-xs font-semibold' },
  md: { container: 'px-4 py-2.5 rounded-lg min-h-11', text: 'text-sm font-semibold' },
  lg: { container: 'px-5 py-3.5 rounded-xl min-h-12', text: 'text-base font-semibold' }
}

/** Tactile design-system button powered by Subiza Uniwind semantic tokens and subtle haptics. */
export function Button({
  title,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  className,
  textClassName,
  style,
  onPress,
  ...props
}: ButtonProps) {
  const colors = useThemeColors()
  const isDisabled = disabled || loading

  const spinnerColor =
    variant === 'primary'
      ? colors.primaryForeground
      : variant === 'destructive'
        ? colors.destructiveForeground
        : colors.foreground

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={(event) => {
        if (process.env.EXPO_OS === 'ios') {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        }
        onPress?.(event)
      }}
      style={({ pressed }) => [
        {
          borderCurve: 'continuous',
          opacity: isDisabled ? 0.5 : pressed ? 0.82 : 1,
          transform: pressed && !isDisabled ? [{ scale: 0.985 }] : undefined
        },
        style
      ]}
      className={cn(
        'flex-row items-center justify-center gap-2',
        variantContainerClasses[variant],
        sizeClasses[size].container,
        className
      )}
      {...props}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <>
          {icon}
          <Text className={cn(sizeClasses[size].text, variantTextClasses[variant], textClassName)}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  )
}
