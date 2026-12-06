import { useQuery } from '@tanstack/react-query'
import { Tabs, useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { AppIcon } from '../../src/components/ui/icon'
import { fetchInboxUnreadCounts } from '../../src/lib/api-client'
import { useThemeColors } from '../../src/lib/theme'
import { useInboxStore } from '../../src/stores/inbox-store'
import { useSessionStore } from '../../src/stores/session-store'

function WorkspaceHeaderTitle() {
  const router = useRouter()
  const colors = useThemeColors()
  const workspaces = useSessionStore((s) => s.workspaces)
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)
  const wsStatus = useInboxStore((s) => s.wsStatus)

  const activeWorkspace = workspaces.find((ws) => ws.id === activeWorkspaceId) ?? workspaces[0]
  const dotColor =
    wsStatus === 'connected'
      ? colors.success
      : wsStatus === 'connecting'
        ? colors.warning
        : colors.subtleForeground

  return (
    <Pressable
      onPress={() => router.push('/workspace-switcher')}
      className="flex-row items-center gap-2 rounded-full bg-muted px-3 py-1.5 border border-border"
    >
      <View className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} />
      <Text numberOfLines={1} className="text-sm font-semibold text-foreground max-w-44">
        {activeWorkspace?.name ?? 'Select Workspace'}
      </Text>
      <AppIcon sf="chevron.down" android="chevron-down" size={14} color={colors.mutedForeground} />
    </Pressable>
  )
}

export default function TabsLayout() {
  const colors = useThemeColors()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const { data: unreadCounts } = useQuery({
    queryKey: ['inbox-unread-counts', activeWorkspaceId],
    queryFn: () => fetchInboxUnreadCounts(activeWorkspaceId as string),
    enabled: Boolean(activeWorkspaceId)
  })

  const unreadNotifications = unreadCounts?.unreadNotifications ?? 0

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primaryText,
        tabBarInactiveTintColor: colors.subtleForeground,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border
        },
        headerStyle: {
          backgroundColor: colors.card
        },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        headerTitle: () => <WorkspaceHeaderTitle />
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Inbox',
          tabBarIcon: ({ color, focused }) => (
            <AppIcon
              sf={focused ? 'tray.full.fill' : 'tray.full'}
              android={focused ? 'mail' : 'mail-outline'}
              size={22}
              color={color}
            />
          )
        }}
      />
      <Tabs.Screen
        name="contacts"
        options={{
          title: 'Contacts',
          tabBarIcon: ({ color, focused }) => (
            <AppIcon
              sf={focused ? 'person.2.fill' : 'person.2'}
              android={focused ? 'people' : 'people-outline'}
              size={22}
              color={color}
            />
          )
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarIcon: ({ color }) => (
            <AppIcon sf="magnifyingglass" android="search" size={22} color={color} />
          )
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: 'Alerts',
          tabBarBadge: unreadNotifications > 0 ? unreadNotifications : undefined,
          tabBarIcon: ({ color, focused }) => (
            <AppIcon
              sf={focused ? 'bell.fill' : 'bell'}
              android={focused ? 'notifications' : 'notifications-outline'}
              size={22}
              color={color}
            />
          )
        }}
      />
    </Tabs>
  )
}
