import { FlashList } from '@shopify/flash-list'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { RefreshControl, View } from 'react-native'
import { ConversationRow } from '../../src/components/inbox/conversation-row'
import { InboxViewTabs } from '../../src/components/inbox/inbox-view-tabs'
import { EmptyState, ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import { fetchConversations, fetchInboxUnreadCounts } from '../../src/lib/api-client'
import { useThemeColors } from '../../src/lib/theme'
import { useInboxStore } from '../../src/stores/inbox-store'
import { useSessionStore } from '../../src/stores/session-store'

export default function InboxTabScreen() {
  const router = useRouter()
  const colors = useThemeColors()

  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)
  const activeView = useInboxStore((s) => s.activeView)
  const setActiveView = useInboxStore((s) => s.setActiveView)

  const { data, isLoading, isRefetching, isError, error, refetch } = useQuery({
    queryKey: ['conversations', activeWorkspaceId, activeView],
    queryFn: () =>
      fetchConversations(activeWorkspaceId as string, {
        view: activeView,
        limit: 50
      }),
    enabled: Boolean(activeWorkspaceId)
  })

  const { data: unreadCounts } = useQuery({
    queryKey: ['inbox-unread-counts', activeWorkspaceId],
    queryFn: () => fetchInboxUnreadCounts(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  const conversations = data?.conversations ?? []

  return (
    <View className="flex-1 bg-background">
      <InboxViewTabs
        activeView={activeView}
        counts={unreadCounts}
        viewCounts={data?.counts}
        onSelect={setActiveView}
      />

      {isLoading ? (
        <SkeletonRows />
      ) : isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'Unable to load conversations.'}
          onRetry={() => void refetch()}
        />
      ) : (
        <FlashList
          data={conversations}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={() => void refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="All caught up"
              description="No conversations match this inbox view right now."
              iconSf="checkmark.seal"
              iconAndroid="checkmark-done-circle-outline"
              actionLabel="Refresh"
              onAction={() => void refetch()}
            />
          }
          renderItem={({ item }) => (
            <ConversationRow
              conversation={item}
              onPress={() => router.push(`/conversation/${item.id}`)}
            />
          )}
        />
      )}
    </View>
  )
}
