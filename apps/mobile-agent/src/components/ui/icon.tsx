import Ionicons from '@expo/vector-icons/Ionicons'
import { type SFSymbol, SymbolView } from 'expo-symbols'
import type { ComponentProps } from 'react'
import type { ColorValue } from 'react-native'

type IoniconName = ComponentProps<typeof Ionicons>['name']

export interface AppIconProps {
  sf: SFSymbol
  android: IoniconName
  size?: number
  color: ColorValue
  weight?: 'regular' | 'medium' | 'semibold' | 'bold'
}

/**
 * Renders native SF Symbols on iOS (`expo-symbols`) and crisp Material/Ionicons on Android.
 * Avoids emoji iconography and ensures platform-idiomatic weights on both platforms.
 */
export function AppIcon({ sf, android, size = 20, color, weight = 'medium' }: AppIconProps) {
  const stringColor = color as string
  if (process.env.EXPO_OS === 'ios') {
    return (
      <SymbolView
        name={sf}
        size={size}
        tintColor={color}
        weight={weight}
        fallback={<Ionicons name={android} size={size} color={stringColor} />}
      />
    )
  }

  return <Ionicons name={android} size={size} color={stringColor} />
}
