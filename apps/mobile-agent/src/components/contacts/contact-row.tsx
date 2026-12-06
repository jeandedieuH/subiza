import type { ContactSummaryDto } from '@subiza/shared'
import { Pressable, Text, View } from 'react-native'
import { formatRelativeTime } from '../../lib/format'
import { useThemeColors } from '../../lib/theme'
import { Avatar } from '../ui/avatar'
import { Badge } from '../ui/badge'

export function ContactRow({
  contact,
  onPress
}: {
  contact: ContactSummaryDto
  onPress: () => void
}) {
  const colors = useThemeColors()
  const title = contact.name ?? contact.primaryEmail ?? contact.phone ?? 'Unnamed Contact'
  const subtitle = [contact.primaryEmail, contact.phone, contact.companyName]
    .filter(Boolean)
    .join(' · ')

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.accent : colors.card
      })}
      className="flex-row items-center gap-3 px-4 py-3.5 border-b border-border"
    >
      <Avatar name={title} imageUrl={contact.avatarUrl} size={42} />
      <View className="flex-1 min-w-0 gap-0.5">
        <View className="flex-row items-center justify-between gap-2">
          <Text numberOfLines={1} className="text-[15px] font-semibold text-foreground flex-1">
            {title}
          </Text>
          <Text
            className="text-xs text-subtle-foreground"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatRelativeTime(contact.lastSeenAt)}
          </Text>
        </View>
        {subtitle ? (
          <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
            {subtitle}
          </Text>
        ) : null}
        {contact.blockedAt ? <Badge label="Blocked" tone="destructive" className="mt-1" /> : null}
      </View>
    </Pressable>
  )
}
