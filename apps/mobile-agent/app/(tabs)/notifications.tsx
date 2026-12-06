import { FlashList } from '@shopify/flash-list'
import type { AgentNotificationDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Pressable, RefreshControl, Text, View } from 'react-native'
import { Badge } from '../../src/components/ui/badge'
import { AppIcon } from '../../src/components/ui/icon'
import { EmptyState, ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from '../../src/lib/api-client'
import { cn } from '../../src/lib/cn'
import { formatRelativeTime } from '../../src/lib/format'
import { useThemeColors } from '../../src/lib/theme'
import { useSessionStore } from '../../src/stores/session-store'

export default function NotificationsTabScreen() {
  const router = useRouter()
  const colors = useThemeColors()
  const queryClient = useQueryClient()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const notificationsQuery = useQuery({
    queryKey: ['notifications', activeWorkspaceId],
    queryFn: () => fetchNotifications(activeWorkspaceId as string, { limit: 60 }),
    enabled: Boolean(activeWorkspaceId)
  })

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(activeWorkspaceId as string),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', activeWorkspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', activeWorkspaceId] })
    }
  })

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(activeWorkspaceId as string, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', activeWorkspaceId] })
      void queryClient.invalidateQueries({ queryKey: ['inbox-unread-counts', activeWorkspaceId] })
    }
  })

  const handleOpenNotification = (item: AgentNotificationDto) => {
    if (!item.readAt) {
      markReadMutation.mutate(item.id)
    }
    if (item.conversationId) {
      router.push(`/conversation/${item.conversationId}`)
    }
  }

  const notifications = notificationsQuery.data?.notifications ?? []
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row items-center justify-between px-4 py-2.5 border-b border-border bg-card">
        <Text className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {unreadCount > 0 ? `${unreadCount} unread` : 'Notifications'}
        </Text>
        {unreadCount > 0 ? (
          <Pressable onPress={() => markAllMutation.mutate()} disabled={markAllMutation.isPending}>
            <Text className="text-xs font-semibold text-primary-text">Mark all read</Text>
          </Pressable>
        ) : null}
      </View>

      {notificationsQuery.isLoading ? (
        <SkeletonRows />
      ) : notificationsQuery.isError ? (
        <ErrorState
          message={
            notificationsQuery.error instanceof Error
              ? notificationsQuery.error.message
              : 'Unable to load alerts.'
          }
          onRetry={() => void notificationsQuery.refetch()}
        />
      ) : (
        <FlashList
          data={notifications}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={notificationsQuery.isRefetching}
              onRefresh={() => void notificationsQuery.refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="No alerts yet"
              description="Mentions, assignments, SLA warnings, and MCP approvals appear here."
              iconSf="bell"
              iconAndroid="notifications-outline"
            />
          }
          renderItem={({ item }) => {
            const isUnread = !item.readAt
            return (
              <Pressable
                onPress={() => handleOpenNotification(item)}
                style={({ pressed }) => ({
                  backgroundColor: pressed ? colors.accent : colors.card
                })}
                className="flex-row items-start gap-3 px-4 py-3.5 border-b border-border"
              >
                <View className="pt-1">
                  <View
                    className={cn(
                      'h-8 w-8 items-center justify-center rounded-full',
                      isUnread ? 'bg-primary-subtle' : 'bg-muted'
                    )}
                  >
                    <AppIcon
                      sf={item.kind === 'mcp_approval' ? 'wrench.fill' : 'bell.fill'}
                      android={item.kind === 'mcp_approval' ? 'construct' : 'notifications'}
                      size={15}
                      color={isUnread ? colors.primaryText : colors.mutedForeground}
                    />
                  </View>
                </View>

                <View className="flex-1 min-w-0 gap-1">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text
                      numberOfLines={1}
                      className={cn(
                        'text-sm text-foreground flex-1',
                        isUnread ? 'font-bold' : 'font-semibold'
                      )}
                    >
                      {item.title}
                    </Text>
                    <Text
                      className="text-xs text-subtle-foreground"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {formatRelativeTime(item.createdAt)}
                    </Text>
                  </View>
                  <Text numberOfLines={2} className="text-[13px] text-muted-foreground leading-4">
                    {item.bodyPreview}
                  </Text>
                  <View className="flex-row items-center gap-2 pt-0.5">
                    <Badge
                      label={item.kind.replace('_', ' ')}
                      tone={isUnread ? 'primary' : 'muted'}
                    />
                  </View>
                </View>
              </Pressable>
            )
          }}
        />
      )}
    </View>
  )
}
