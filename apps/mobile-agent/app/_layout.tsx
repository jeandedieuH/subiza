import '../global.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Stack, useRouter, useSegments } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { fetchAuthSession, fetchWorkspaces } from '../src/lib/api-client'
import { usePushNotifications } from '../src/lib/push-notifications'
import { useAgentRealtime } from '../src/lib/realtime'
import { useThemeColors } from '../src/lib/theme'
import { useSessionStore } from '../src/stores/session-store'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1
    }
  }
})

function AppShell() {
  const router = useRouter()
  const segments = useSegments()
  const colors = useThemeColors()

  const hydrated = useSessionStore((s) => s.hydrated)
  const authToken = useSessionStore((s) => s.authToken)
  const user = useSessionStore((s) => s.user)
  const hydrate = useSessionStore((s) => s.hydrate)
  const setUser = useSessionStore((s) => s.setUser)
  const setWorkspaces = useSessionStore((s) => s.setWorkspaces)
  const signOut = useSessionStore((s) => s.signOut)

  useAgentRealtime()
  usePushNotifications()

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  // Verify persisted Bearer session and load workspaces on startup.
  useEffect(() => {
    if (!hydrated || !authToken) return
    let cancelled = false

    async function bootstrapSession() {
      try {
        if (!user) {
          const session = await fetchAuthSession()
          if (!cancelled) setUser(session.user)
        }
        const { workspaces } = await fetchWorkspaces()
        if (!cancelled) await setWorkspaces(workspaces)
      } catch {
        if (!cancelled) await signOut()
      }
    }

    void bootstrapSession()
    return () => {
      cancelled = true
    }
  }, [authToken, hydrated, setUser, setWorkspaces, signOut, user])

  // Auth route guard: redirect unauthenticated sessions to /(auth)/login.
  useEffect(() => {
    if (!hydrated) return
    const inAuthGroup = segments[0] === '(auth)'
    if (!authToken && !inAuthGroup) {
      router.replace('/(auth)/login')
    } else if (authToken && inAuthGroup) {
      router.replace('/(tabs)')
    }
  }, [authToken, hydrated, router, segments])

  if (!hydrated) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    )
  }

  return (
    <>
      <StatusBar style={colors.isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.card },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background }
        }}
      >
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="conversation/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', title: 'Conversation' }}
        />
        <Stack.Screen
          name="contact/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', title: 'Contact' }}
        />
        <Stack.Screen
          name="company/[id]"
          options={{ headerBackButtonDisplayMode: 'minimal', title: 'Company' }}
        />
        <Stack.Screen
          name="workspace-switcher"
          options={{
            presentation: 'formSheet',
            sheetGrabberVisible: true,
            title: 'Workspaces & Settings'
          }}
        />
      </Stack>
    </>
  )
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <QueryClientProvider client={queryClient}>
            <AppShell />
          </QueryClientProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
