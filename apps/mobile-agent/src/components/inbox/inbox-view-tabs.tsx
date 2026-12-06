import type { InboxUnreadCountsDto, InboxView, InboxViewCountsDto } from '@subiza/shared'
import * as Haptics from 'expo-haptics'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { cn } from '../../lib/cn'
import { INBOX_VIEW_OPTIONS } from '../../lib/format'

function getCountForView(
  view: InboxView,
  counts?: InboxUnreadCountsDto,
  viewCounts?: InboxViewCountsDto
): number | null {
  const source = counts?.byView ?? viewCounts
  if (!source) return null
  if (view === 'resolved') return source.resolved
  return source[view] ?? null
}

/** Horizontal scrollable view filter strip with tabular unread counters and tactile feedback. */
export function InboxViewTabs({
  activeView,
  counts,
  viewCounts,
  onSelect
}: {
  activeView: InboxView
  counts?: InboxUnreadCountsDto
  viewCounts?: InboxViewCountsDto
  onSelect: (view: InboxView) => void
}) {
  return (
    <View className="border-b border-border bg-background">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 10, gap: 8 }}
      >
        {INBOX_VIEW_OPTIONS.map((option) => {
          const isActive = option.id === activeView
          const count = getCountForView(option.id, counts, viewCounts)
          return (
            <Pressable
              key={option.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              onPress={() => {
                if (process.env.EXPO_OS === 'ios') {
                  void Haptics.selectionAsync()
                }
                onSelect(option.id)
              }}
              style={({ pressed }) => ({
                borderCurve: 'continuous',
                opacity: pressed ? 0.78 : 1
              })}
              className={cn(
                'flex-row items-center gap-1.5 rounded-full px-3.5 py-1.5 border',
                isActive ? 'bg-primary border-primary' : 'bg-card border-border'
              )}
            >
              <Text
                className={cn(
                  'text-[13px] font-semibold',
                  isActive ? 'text-primary-foreground' : 'text-foreground'
                )}
              >
                {option.label}
              </Text>
              {count !== null && count > 0 ? (
                <View
                  className={cn(
                    'rounded-full px-1.5 py-0.5 min-w-5 items-center',
                    isActive ? 'bg-black/15' : 'bg-muted'
                  )}
                >
                  <Text
                    className={cn(
                      'text-[11px] font-bold',
                      isActive ? 'text-primary-foreground' : 'text-muted-foreground'
                    )}
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {count > 99 ? '99+' : count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
