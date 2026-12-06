import { FlashList } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Badge } from '../src/components/ui/badge'
import { Button } from '../src/components/ui/button'
import { AppIcon } from '../src/components/ui/icon'
import { signOutRequest } from '../src/lib/api-client'
import { cn } from '../src/lib/cn'
import { type ThemePreference, useThemeColors } from '../src/lib/theme'
import { useInboxStore } from '../src/stores/inbox-store'
import { useSessionStore } from '../src/stores/session-store'

const THEME_OPTIONS: Array<{ id: ThemePreference; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' }
]

export default function WorkspaceSwitcherModal() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const colors = useThemeColors()

  const user = useSessionStore((s) => s.user)
  const serverUrl = useSessionStore((s) => s.serverUrl)
  const workspaces = useSessionStore((s) => s.workspaces)
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)
  const themePreference = useSessionStore((s) => s.themePreference)
  const setActiveWorkspaceId = useSessionStore((s) => s.setActiveWorkspaceId)
  const setThemePreference = useSessionStore((s) => s.setThemePreference)
  const signOut = useSessionStore((s) => s.signOut)
  const resetInbox = useInboxStore((s) => s.reset)

  const handleSelectWorkspace = async (workspaceId: string) => {
    await setActiveWorkspaceId(workspaceId)
    router.back()
  }

  const handleSignOut = async () => {
    await signOutRequest()
    resetInbox()
    await signOut()
  }

  return (
    <View
      className="flex-1 bg-background px-4 pt-4 gap-5"
      style={{ paddingBottom: Math.max(insets.bottom, 20) }}
    >
      <View
        className="rounded-2xl bg-card border border-border p-4 gap-1"
        style={{ borderCurve: 'continuous' }}
      >
        <Text className="text-base font-bold text-foreground">{user?.name ?? 'Agent'}</Text>
        <Text selectable className="text-xs text-muted-foreground">
          {user?.email}
        </Text>
        <Text selectable className="text-xs font-mono text-primary-text pt-1">
          {serverUrl}
        </Text>
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
          Appearance
        </Text>
        <View className="flex-row rounded-xl bg-muted p-1 border border-border">
          {THEME_OPTIONS.map((opt) => {
            const active = themePreference === opt.id
            return (
              <Pressable
                key={opt.id}
                onPress={() => void setThemePreference(opt.id)}
                className={cn(
                  'flex-1 items-center rounded-lg py-2',
                  active ? 'bg-card' : 'bg-transparent'
                )}
              >
                <Text
                  className={cn(
                    'text-xs font-semibold',
                    active ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {opt.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      <View className="flex-1 gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
          Workspaces ({workspaces.length})
        </Text>
        <View
          className="flex-1 rounded-2xl overflow-hidden border border-border bg-card"
          style={{ borderCurve: 'continuous' }}
        >
          <FlashList
            data={workspaces}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const isSelected = item.id === activeWorkspaceId
              return (
                <Pressable
                  onPress={() => void handleSelectWorkspace(item.id)}
                  className="flex-row items-center justify-between px-4 py-3.5 border-b border-border"
                >
                  <View className="gap-0.5 flex-1 min-w-0 pr-2">
                    <Text numberOfLines={1} className="text-sm font-semibold text-foreground">
                      {item.name}
                    </Text>
                    <Text numberOfLines={1} className="text-xs text-muted-foreground">
                      {item.slug} · {item.role}
                    </Text>
                  </View>
                  {isSelected ? (
                    <AppIcon
                      sf="checkmark.circle.fill"
                      android="checkmark-circle"
                      size={20}
                      color={colors.primary}
                    />
                  ) : (
                    <Badge label="Switch" tone="muted" />
                  )}
                </Pressable>
              )
            }}
          />
        </View>
      </View>

      <Button title="Sign Out" variant="destructive" onPress={() => void handleSignOut()} />
    </View>
  )
}
