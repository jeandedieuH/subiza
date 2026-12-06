import { FlashList, type FlashListRef } from '@shopify/flash-list'
import type { McpApprovalDto, TimelineEventDto } from '@subiza/shared'
import { useMemo, useRef } from 'react'
import { View } from 'react-native'
import { useThemeColors } from '../../lib/theme'
import { EmptyState } from '../ui/state-view'
import { TimelineEventItem } from './message-bubble'

/**
 * Virtualized conversation timeline powered by FlashList v2.
 * Uses `maintainVisibleContentPosition` with `startRenderingFromBottom` (no `inverted` hack)
 * and interactive keyboard dismissal so scrolling into history feels native on iOS & Android.
 */
export function MessageTimeline({
  events,
  approvals,
  busyApprovalId,
  onQuoteReply,
  onApproveMcp,
  onRejectMcp
}: {
  events: TimelineEventDto[]
  approvals: McpApprovalDto[]
  busyApprovalId: string | null
  onQuoteReply: (event: TimelineEventDto) => void
  onApproveMcp: (approvalId: string) => void
  onRejectMcp: (approvalId: string) => void
}) {
  const colors = useThemeColors()
  const listRef = useRef<FlashListRef<TimelineEventDto>>(null)

  const eventById = useMemo(() => {
    const map = new Map<string, TimelineEventDto>()
    for (const evt of events) map.set(evt.id, evt)
    return map
  }, [events])

  const approvalById = useMemo(() => {
    const map = new Map<string, McpApprovalDto>()
    for (const item of approvals) map.set(item.id, item)
    return map
  }, [approvals])

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <FlashList
        ref={listRef}
        data={events}
        keyExtractor={(item) => item.id}
        getItemType={(item) => item.eventType}
        contentContainerStyle={{ paddingVertical: 12 }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={{
          autoscrollToBottomThreshold: 0.25,
          animateAutoScrollToBottom: true,
          startRenderingFromBottom: true
        }}
        ListEmptyComponent={
          <EmptyState
            title="Start the conversation"
            description="No messages in this thread yet. Send a reply or leave an internal note below."
            iconSf="bubble.left.and.bubble.right"
            iconAndroid="chatbubbles-outline"
          />
        }
        renderItem={({ item }) => {
          const meta = item.channelMeta as Record<string, unknown>
          const approvalId = typeof meta.approvalId === 'string' ? meta.approvalId : undefined
          const approval = approvalId ? approvalById.get(approvalId) : undefined
          const quotedEvent = item.replyToEventId ? eventById.get(item.replyToEventId) : undefined

          return (
            <TimelineEventItem
              event={item}
              quotedEvent={quotedEvent}
              approval={approval}
              isApprovalBusy={Boolean(approvalId && busyApprovalId === approvalId)}
              onQuoteReply={onQuoteReply}
              onApproveMcp={onApproveMcp}
              onRejectMcp={onRejectMcp}
            />
          )
        }}
      />
    </View>
  )
}
