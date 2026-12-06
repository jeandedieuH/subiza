import type { CompanyDto } from '@subiza/shared'
import { Pressable, Text, View } from 'react-native'
import { useThemeColors } from '../../lib/theme'
import { Avatar } from '../ui/avatar'
import { Badge } from '../ui/badge'

export function CompanyRow({ company, onPress }: { company: CompanyDto; onPress: () => void }) {
  const colors = useThemeColors()

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.accent : colors.card
      })}
      className="flex-row items-center gap-3 px-4 py-3.5 border-b border-border"
    >
      <Avatar name={company.name} imageUrl={company.logoUrl} size={42} />
      <View className="flex-1 min-w-0 gap-0.5">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-foreground">
          {company.name}
        </Text>
        {company.domain ? (
          <Text numberOfLines={1} className="text-[13px] text-muted-foreground">
            {company.domain}
          </Text>
        ) : null}
      </View>
      {company.contactCount !== undefined ? (
        <Badge label={`${company.contactCount} contacts`} tone="muted" />
      ) : null}
    </Pressable>
  )
}
