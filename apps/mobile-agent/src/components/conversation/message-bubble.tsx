import type { McpApprovalDto, TimelineEventDto } from '@subiza/shared'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import { buildAuthenticatedMediaSource } from '../../lib/api-client'
import { cn } from '../../lib/cn'
import { formatMessageTimestamp } from '../../lib/format'
import { useThemeColors } from '../../lib/theme'
import { AppIcon } from '../ui/icon'
import { McpApprovalCard } from './mcp-approval-card'
import { VoiceNotePlayer } from './voice-note-player'

function renderDeliveryStatus(
  status: TimelineEventDto['deliveryStatus'],
  color: string,
  readColor: string
) {
  if (!status) return null
  if (status === 'failed') {
    return (
      <AppIcon sf="exclamationmark.circle.fill" android="alert-circle" size={12} color="#EF4444" />
    )
  }
  if (status === 'read') {
    return (
      <AppIcon sf="checkmark.circle.fill" android="checkmark-done" size={12} color={readColor} />
    )
  }
  if (status === 'delivered') {
    return <AppIcon sf="checkmark" android="checkmark-done" size={12} color={color} />
  }
  return <AppIcon sf="checkmark" android="checkmark" size={12} color={color} />
}

/**
 * Renders any canonical `TimelineEventDto` in the conversation timeline:
 * customer/agent/AI messages, quoted replies, voice notes, images, files,
 * internal notes, AI reasoning traces, MCP approvals, and system changes.
 */
export function TimelineEventItem({
  event,
  quotedEvent,
  approval,
  isApprovalBusy,
  onQuoteReply,
  onApproveMcp,
  onRejectMcp
}: {
  event: TimelineEventDto
  quotedEvent?: TimelineEventDto
  approval?: McpApprovalDto
  isApprovalBusy: boolean
  onQuoteReply: (event: TimelineEventDto) => void
  onApproveMcp: (approvalId: string) => void
  onRejectMcp: (approvalId: string) => void
}) {
  const colors = useThemeColors()
  const [traceExpanded, setTraceExpanded] = useState(false)
  const [showOriginalTranslation, setShowOriginalTranslation] = useState(false)

  if (event.eventType === 'tool_approval_request') {
    return (
      <McpApprovalCard
        event={event}
        approval={approval}
        isBusy={isApprovalBusy}
        onApprove={onApproveMcp}
        onReject={onRejectMcp}
      />
    )
  }

  if (
    event.eventType === 'status_change' ||
    event.eventType === 'assignment' ||
    event.eventType === 'sla_warning' ||
    event.eventType === 'sla_breach'
  ) {
    const isWarning = event.eventType === 'sla_warning' || event.eventType === 'sla_breach'
    return (
      <View className="items-center px-4 py-2">
        <View
          className={cn(
            'rounded-full px-3 py-1 border',
            isWarning ? 'bg-warning-subtle border-warning/30' : 'bg-muted border-border'
          )}
        >
          <Text
            className={cn(
              'text-[11px] font-medium text-center',
              isWarning ? 'text-warning' : 'text-muted-foreground'
            )}
          >
            {event.bodyMarkdown || `${event.eventType.replace('_', ' ')}`} ·{' '}
            {formatMessageTimestamp(event.createdAt)}
          </Text>
        </View>
      </View>
    )
  }

  if (event.eventType === 'ai_trace' || event.eventType === 'tool_approval_resolution') {
    return (
      <View className="px-4 py-1">
        <Pressable
          onPress={() => setTraceExpanded((v) => !v)}
          className="rounded-xl bg-card border border-border px-3 py-2 gap-1.5"
          style={{ borderCurve: 'continuous' }}
        >
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-1.5">
              <AppIcon sf="sparkles" android="sparkles" size={13} color={colors.primaryText} />
              <Text className="text-xs font-semibold text-foreground">
                {event.eventType === 'ai_trace'
                  ? 'AI Reasoning & Sources'
                  : 'Tool Execution Result'}
              </Text>
            </View>
            <AppIcon
              sf={traceExpanded ? 'chevron.up' : 'chevron.down'}
              android={traceExpanded ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={colors.mutedForeground}
            />
          </View>
          {traceExpanded ? (
            <Text selectable className="text-xs text-muted-foreground leading-4">
              {event.bodyMarkdown}
            </Text>
          ) : null}
        </Pressable>
      </View>
    )
  }

  const isInternal = event.visibility === 'internal' || event.eventType === 'internal_note'
  const isOutgoing = !isInternal && (event.actorType === 'agent' || event.actorType === 'ai_agent')
  const isAi = event.actorType === 'ai_agent'

  const translationEntries = event.translations ? Object.entries(event.translations) : []
  const firstTranslation = translationEntries[0]?.[1]
  const displayBody =
    firstTranslation && !showOriginalTranslation ? firstTranslation : event.bodyMarkdown

  if (isInternal) {
    return (
      <View className="px-4 py-1.5 items-end">
        <View
          className="max-w-[88%] rounded-2xl bg-primary-subtle border border-primary/35 px-3.5 py-2.5 gap-1.5"
          style={{ borderCurve: 'continuous' }}
        >
          <View className="flex-row items-center gap-1.5">
            <AppIcon sf="lock.fill" android="lock-closed" size={11} color={colors.primaryText} />
            <Text className="text-[11px] font-semibold text-primary-text">
              Internal Note · {event.actorName || 'Agent'}
            </Text>
          </View>
          {displayBody ? (
            <Text selectable className="text-[14px] leading-5 text-foreground">
              {displayBody}
            </Text>
          ) : null}
          <Text
            className="text-[10px] text-subtle-foreground self-end"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatMessageTimestamp(event.createdAt)}
          </Text>
        </View>
      </View>
    )
  }

  return (
    <View className={cn('px-4 py-1.5', isOutgoing ? 'items-end' : 'items-start')}>
      <Pressable
        onLongPress={() => {
          if (process.env.EXPO_OS === 'ios') {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
          }
          onQuoteReply(event)
        }}
        delayLongPress={320}
        className={cn(
          'max-w-[85%] rounded-2xl px-3.5 py-2.5 gap-2',
          isOutgoing ? 'bg-primary' : 'bg-card border border-border'
        )}
        style={{ borderCurve: 'continuous' }}
      >
        {!isOutgoing || isAi ? (
          <View className="flex-row items-center gap-1.5">
            {isAi ? (
              <AppIcon
                sf="sparkles"
                android="sparkles"
                size={11}
                color={isOutgoing ? colors.primaryForeground : colors.primaryText}
              />
            ) : null}
            <Text
              className={cn(
                'text-[11px] font-semibold',
                isOutgoing ? 'text-primary-foreground/80' : 'text-muted-foreground'
              )}
            >
              {event.actorName || (isAi ? 'AI Assistant' : 'Customer')}
            </Text>
          </View>
        ) : null}

        {quotedEvent ? (
          <View
            className={cn(
              'rounded-lg px-2.5 py-1.5 border-l-2',
              isOutgoing ? 'bg-black/10 border-primary-foreground/60' : 'bg-muted border-primary'
            )}
          >
            <Text
              numberOfLines={1}
              className={cn(
                'text-[11px] font-semibold',
                isOutgoing ? 'text-primary-foreground/85' : 'text-foreground'
              )}
            >
              {quotedEvent.actorName || 'Reply'}
            </Text>
            <Text
              numberOfLines={2}
              className={cn(
                'text-xs',
                isOutgoing ? 'text-primary-foreground/75' : 'text-muted-foreground'
              )}
            >
              {quotedEvent.bodyMarkdown || 'Attachment'}
            </Text>
          </View>
        ) : null}

        {event.attachments.map((att) => {
          if (att.mimeType.startsWith('audio/')) {
            return (
              <VoiceNotePlayer
                key={att.id}
                attachment={att}
                transcriptText={event.transcriptText}
                isOutgoing={isOutgoing}
              />
            )
          }
          if (att.mimeType.startsWith('image/')) {
            return (
              <Image
                key={att.id}
                source={buildAuthenticatedMediaSource(att.url)}
                style={{ width: 220, height: 165, borderRadius: 10 }}
                contentFit="cover"
                transition={150}
              />
            )
          }
          return (
            <Pressable
              key={att.id}
              onPress={() => void Linking.openURL(buildAuthenticatedMediaSource(att.url).uri)}
              className={cn(
                'flex-row items-center gap-2 rounded-lg px-2.5 py-2 border',
                isOutgoing ? 'bg-black/10 border-black/10' : 'bg-muted border-border'
              )}
            >
              <AppIcon
                sf="doc.fill"
                android="document-attach"
                size={16}
                color={isOutgoing ? colors.primaryForeground : colors.foreground}
              />
              <Text
                numberOfLines={1}
                className={cn(
                  'text-xs font-medium flex-1',
                  isOutgoing ? 'text-primary-foreground' : 'text-foreground'
                )}
              >
                {att.filename}
              </Text>
            </Pressable>
          )
        })}

        {displayBody ? (
          <Text
            selectable
            className={cn(
              'text-[15px] leading-[21px]',
              isOutgoing ? 'text-primary-foreground' : 'text-foreground'
            )}
          >
            {displayBody}
          </Text>
        ) : null}

        {firstTranslation ? (
          <Pressable onPress={() => setShowOriginalTranslation((v) => !v)}>
            <Text
              className={cn(
                'text-[11px] font-medium underline',
                isOutgoing ? 'text-primary-foreground/80' : 'text-primary-text'
              )}
            >
              {showOriginalTranslation ? 'Show translation' : 'View original'}
            </Text>
          </Pressable>
        ) : null}

        <View className="flex-row items-center justify-end gap-1 pt-0.5">
          <Text
            className={cn(
              'text-[10px]',
              isOutgoing ? 'text-primary-foreground/75' : 'text-subtle-foreground'
            )}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatMessageTimestamp(event.createdAt)}
          </Text>
          {isOutgoing
            ? renderDeliveryStatus(event.deliveryStatus, 'rgba(24,18,7,0.65)', '#181207')
            : null}
        </View>
      </Pressable>
    </View>
  )
}
