import type { TimelineEventDto } from '@subiza/shared'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import * as Haptics from 'expo-haptics'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { buildAuthenticatedMediaSource } from '../../lib/api-client'
import { cn } from '../../lib/cn'
import { formatDurationSeconds } from '../../lib/format'
import { useThemeColors } from '../../lib/theme'
import { AppIcon } from '../ui/icon'

/**
 * Streams customer or agent voice notes over HTTP Range 206 using `expo-audio`.
 * Automatically injects the agent Bearer token header for protected workspace attachments.
 */
export function VoiceNotePlayer({
  attachment,
  transcriptText,
  isOutgoing
}: {
  attachment: TimelineEventDto['attachments'][number]
  transcriptText?: string | null
  isOutgoing: boolean
}) {
  const colors = useThemeColors()
  const [showTranscript, setShowTranscript] = useState(false)

  const source = useMemo(() => buildAuthenticatedMediaSource(attachment.url), [attachment.url])
  const player = useAudioPlayer(source)
  const status = useAudioPlayerStatus(player)

  const duration = Math.max(status.duration, 0)
  const currentTime = Math.max(status.currentTime, 0)
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  const togglePlayback = () => {
    if (process.env.EXPO_OS === 'ios') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    }
    if (status.playing) {
      player.pause()
      return
    }
    if (duration > 0 && currentTime >= duration - 0.15) {
      void player.seekTo(0)
    }
    player.play()
  }

  return (
    <View
      className={cn(
        'rounded-xl px-3 py-2.5 gap-2 border',
        isOutgoing ? 'bg-black/10 border-black/10' : 'bg-muted border-border'
      )}
      style={{ borderCurve: 'continuous' }}
    >
      <View className="flex-row items-center gap-2.5">
        <Pressable
          onPress={togglePlayback}
          accessibilityRole="button"
          accessibilityLabel={status.playing ? 'Pause voice note' : 'Play voice note'}
          className={cn(
            'h-9 w-9 items-center justify-center rounded-full',
            isOutgoing ? 'bg-primary-foreground' : 'bg-primary'
          )}
        >
          <AppIcon
            sf={status.playing ? 'pause.fill' : 'play.fill'}
            android={status.playing ? 'pause' : 'play'}
            size={15}
            color={isOutgoing ? colors.primary : colors.primaryForeground}
          />
        </Pressable>

        <View className="flex-1 gap-1.5">
          <View
            className={cn(
              'h-1.5 w-full rounded-full overflow-hidden',
              isOutgoing ? 'bg-black/20' : 'bg-border'
            )}
          >
            <View
              className={cn(
                'h-full rounded-full',
                isOutgoing ? 'bg-primary-foreground' : 'bg-primary'
              )}
              style={{ width: `${progressPct}%` }}
            />
          </View>
          <View className="flex-row items-center justify-between">
            <Text
              numberOfLines={1}
              className={cn(
                'text-[11px] font-medium flex-1 mr-2',
                isOutgoing ? 'text-primary-foreground/80' : 'text-muted-foreground'
              )}
            >
              {attachment.filename || 'Voice note'}
            </Text>
            <Text
              className={cn(
                'text-[11px]',
                isOutgoing ? 'text-primary-foreground/80' : 'text-muted-foreground'
              )}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatDurationSeconds(currentTime)}
              {duration > 0 ? ` / ${formatDurationSeconds(duration)}` : ''}
            </Text>
          </View>
        </View>
      </View>

      {transcriptText ? (
        <View className="gap-1">
          <Pressable
            onPress={() => setShowTranscript((v) => !v)}
            className="flex-row items-center gap-1 self-start"
          >
            <Text
              className={cn(
                'text-[11px] font-semibold',
                isOutgoing ? 'text-primary-foreground' : 'text-primary-text'
              )}
            >
              {showTranscript ? 'Hide transcript' : 'View transcript'}
            </Text>
          </Pressable>
          {showTranscript ? (
            <Text
              selectable
              className={cn(
                'text-xs leading-4',
                isOutgoing ? 'text-primary-foreground/90' : 'text-foreground'
              )}
            >
              {transcriptText}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
