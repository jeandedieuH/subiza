import type { ConversationSummaryDto } from '@subiza/shared'
import { Pressable, Text, View } from 'react-native'
import { cn } from '../../lib/cn'
import { formatChannelLabel, formatRelativeTime } from '../../lib/format'
import { useThemeColors } from '../../lib/theme'
import { Avatar } from '../ui/avatar'
import { Badge } from '../ui/badge'
import { AppIcon } from '../ui/icon'

function getChannelIcon(channel: string): {
  sf: React.ComponentProps<typeof AppIcon>['sf']
  android: React.ComponentProps<typeof AppIcon>['android']
} {
  switch (channel) {
    case 'email':
      return { sf: 'envelope.fill', android: 'mail' }
    case 'whatsapp':
      return { sf: 'message.fill', android: 'logo-whatsapp' }
    case 'instagram':
      return { sf: 'camera.fill', android: 'logo-instagram' }
    case 'telegram':
      return { sf: 'paperplane.fill', android: 'paper-plane' }
    case 'twilio_sms':
      return { sf: 'bubble.left.fill', android: 'chatbox-ellipses' }
    default:
      return { sf: 'bubble.left.and.bubble.right.fill', android: 'chatbubbles' }
  }
}

/** High-craft conversation list row styled with Subiza Obsidian & Gold semantic tokens. */
export function ConversationRow({
  conversation,
  onPress
}: {
  conversation: ConversationSummaryDto
  onPress: () => void
}) {
  const colors = useThemeColors()
  const contactName = conversation.contactName ?? conversation.contactEmail ?? 'Visitor'
  const isUnread = Boolean(conversation.unread)
  const channelIcon = getChannelIcon(conversation.channel)
  const priorityTone =
    conversation.priority === 'urgent'
      ? 'destructive'
      : conversation.priority === 'high'
        ? 'warning'
        : null

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Conversation with ${contactName}`}
      style={({ pressed }) => ({
        backgroundColor: pressed ? colors.accent : colors.card
      })}
      className="flex-row items-start gap-3 px-4 py-3.5 border-b border-border"
    >
      <View className="relative pt-0.5">
        <Avatar name={contactName} size={44} />
        <View className="absolute -bottom-1 -right-1 h-5 w-5 items-center justify-center rounded-full bg-card border border-border">
          <AppIcon
            sf={channelIcon.sf}
            android={channelIcon.android}
            size={11}
            color={colors.mutedForeground}
          />
        </View>
      </View>

      <View className="flex-1 min-w-0 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
            {isUnread ? <View className="h-2 w-2 rounded-full bg-primary" /> : null}
            <Text
              numberOfLines={1}
              className={cn(
                'text-[15px] text-foreground flex-1',
                isUnread ? 'font-bold' : 'font-semibold'
              )}
            >
              {contactName}
            </Text>
          </View>
          <Text
            className={cn(
              'text-xs',
              isUnread ? 'text-primary-text font-semibold' : 'text-subtle-foreground'
            )}
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatRelativeTime(conversation.lastEventAt ?? conversation.updatedAt)}
          </Text>
        </View>

        {conversation.subject ? (
          <Text numberOfLines={1} className="text-[13px] font-medium text-foreground/90">
            {conversation.subject}
          </Text>
        ) : null}

        <Text
          numberOfLines={2}
          className={cn(
            'text-[13px] leading-[18px]',
            isUnread ? 'text-foreground/90 font-medium' : 'text-muted-foreground'
          )}
        >
          {conversation.lastEventPreview || 'No messages yet'}
        </Text>

        <View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
          <Badge label={formatChannelLabel(conversation.channel)} tone="muted" />
          {conversation.status === 'pending_ai' ? (
            <Badge label="AI Active" tone="primary" />
          ) : conversation.status === 'snoozed' ? (
            <Badge label="Snoozed" tone="info" />
          ) : conversation.status === 'resolved' ? (
            <Badge label="Resolved" tone="success" />
          ) : null}
          {priorityTone ? (
            <Badge label={conversation.priority.toUpperCase()} tone={priorityTone} />
          ) : null}
          {conversation.assigneeName ? (
            <Badge label={conversation.assigneeName.split(' ')[0] ?? 'Assigned'} tone="default" />
          ) : null}
        </View>
      </View>
    </Pressable>
  )
}
