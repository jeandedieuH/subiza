import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useEffect, useRef } from 'react'
import { useSessionStore } from '../stores/session-store'
import { registerExpoPushToken } from './api-client'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true
  })
})

/** Extracts a safe in-app route from an Expo push notification payload. */
export function parseNotificationDeepLink(
  data: Record<string, unknown> | undefined
): string | null {
  if (!data) return null

  const conversationId = data.conversationId
  if (typeof conversationId === 'string' && conversationId.trim().length > 0) {
    return `/conversation/${conversationId.trim()}`
  }

  const rawUrl = data.url
  if (typeof rawUrl === 'string' && rawUrl.startsWith('/')) {
    if (rawUrl.startsWith('/conversation/') || rawUrl === '/notifications') {
      return rawUrl
    }
  }

  return null
}

/**
 * Registers the device Expo push token with the active Subiza workspace and handles
 * both cold-start and foreground/background notification taps.
 */
export function usePushNotifications() {
  const router = useRouter()
  const authToken = useSessionStore((s) => s.authToken)
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)
  const registeredKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!authToken || !activeWorkspaceId) return
    const workspaceId = activeWorkspaceId
    let cancelled = false

    async function register() {
      if (!Device.isDevice) return
      try {
        if (process.env.EXPO_OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Subiza Agent Alerts',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 200, 150, 200]
          })
        }

        const existing = await Notifications.getPermissionsAsync()
        let finalStatus = existing.status
        if (finalStatus !== 'granted') {
          const asked = await Notifications.requestPermissionsAsync()
          finalStatus = asked.status
        }
        if (finalStatus !== 'granted' || cancelled) return

        const projectId =
          Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId
        const tokenRes = projectId
          ? await Notifications.getExpoPushTokenAsync({ projectId })
          : await Notifications.getExpoPushTokenAsync()

        if (cancelled || !tokenRes.data) return
        const regKey = `${workspaceId}:${tokenRes.data}`
        if (registeredKeyRef.current === regKey) return

        await registerExpoPushToken(
          workspaceId,
          tokenRes.data,
          Device.modelName ?? Device.deviceName ?? undefined
        )
        registeredKeyRef.current = regKey
      } catch {
        // Push registration is best-effort (fails gracefully in simulators / offline)
      }
    }

    void register()
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId, authToken])

  useEffect(() => {
    const navigateFromResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return
      const data = response.notification.request.content.data as Record<string, unknown> | undefined
      const workspaceId = typeof data?.workspaceId === 'string' ? data.workspaceId : null
      if (workspaceId && workspaceId !== useSessionStore.getState().activeWorkspaceId) {
        void useSessionStore.getState().setActiveWorkspaceId(workspaceId)
      }
      const route = parseNotificationDeepLink(data)
      if (route) {
        router.push(route as never)
      }
    }

    void Notifications.getLastNotificationResponseAsync().then(navigateFromResponse)
    const sub = Notifications.addNotificationResponseReceivedListener(navigateFromResponse)
    return () => {
      sub.remove()
    }
  }, [router])
}
