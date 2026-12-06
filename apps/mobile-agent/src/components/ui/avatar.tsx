import { Image } from 'expo-image'
import { Text, View } from 'react-native'
import { buildAuthenticatedMediaSource } from '../../lib/api-client'
import { cn } from '../../lib/cn'
import { getInitials } from '../../lib/format'

export interface AvatarProps {
  name?: string | null
  imageUrl?: string | null
  size?: number
  className?: string
  presenceColor?: string | null
}

/** Contact/agent avatar with authenticated image loading and crisp initials fallback. */
export function Avatar({ name, imageUrl, size = 40, className, presenceColor }: AvatarProps) {
  const initials = getInitials(name)
  const fontSize = Math.max(11, Math.round(size * 0.36))

  return (
    <View
      className={cn(
        'relative items-center justify-center rounded-full bg-primary-subtle border border-border overflow-visible',
        className
      )}
      style={{ width: size, height: size }}
    >
      {imageUrl ? (
        <Image
          source={buildAuthenticatedMediaSource(imageUrl)}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
          transition={150}
        />
      ) : (
        <Text className="font-semibold text-primary-text" style={{ fontSize }} numberOfLines={1}>
          {initials}
        </Text>
      )}
      {presenceColor ? (
        <View
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card"
          style={{ backgroundColor: presenceColor }}
        />
      ) : null}
    </View>
  )
}
