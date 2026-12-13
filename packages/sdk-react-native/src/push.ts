import type { SubizaSession } from '@subiza/core/client'
import { useEffect, useRef, useState } from 'react'

/**
 * Expo push-notification registration helpers.
 *
 * Native notification permission and token acquisition stay app-owned because
 * Expo projects choose different notification setups; these helpers only bridge
 * the host's `expo-notifications` module and the session's device endpoint.
 */

export interface ExpoPushNotificationsAdapter {
  getPermissionsAsync(): Promise<{ granted: boolean }>
  requestPermissionsAsync(): Promise<{ granted: boolean }>
  getExpoPushTokenAsync(input?: { projectId?: string }): Promise<{ data: string }>
}

export interface RegisterExpoPushDeviceInput {
  session: SubizaSession
  notifications: ExpoPushNotificationsAdapter
  platform: 'ios' | 'android' | 'web'
  projectId?: string | undefined
  appVersion?: string | undefined
  locale?: string | undefined
  timezone?: string | undefined
}

/** Obtains an Expo push token through the host app's notifications module and registers it. */
export async function registerExpoPushDevice({
  session,
  notifications,
  platform,
  projectId,
  appVersion,
  locale,
  timezone
}: RegisterExpoPushDeviceInput) {
  const currentPermission = await notifications.getPermissionsAsync()
  const permission = currentPermission.granted
    ? currentPermission
    : await notifications.requestPermissionsAsync()
  if (!permission.granted)
    return { registered: false as const, reason: 'permission-denied' as const }

  const token = await notifications.getExpoPushTokenAsync(projectId ? { projectId } : {})
  await session.devices.registerPush({
    platform,
    pushToken: token.data,
    ...(appVersion ? { appVersion } : {}),
    ...(locale ? { locale } : {}),
    ...(timezone ? { timezone } : {})
  })
  return { registered: true as const, pushToken: token.data }
}

export interface PushRegistrationState {
  status: 'idle' | 'registering' | 'registered' | 'permission-denied' | 'error'
  pushToken: string | null
  error: string | null
}

/** React hook for Expo apps: performs permission/request/token registration once enabled. */
export function useSubizaPushRegistration(
  input: Omit<RegisterExpoPushDeviceInput, 'session'> & {
    session: SubizaSession | null
    /** Gate registration on app state (e.g. user consent); resets when flipped off. */
    enabled?: boolean
  }
): PushRegistrationState {
  const [state, setState] = useState<PushRegistrationState>({
    status: 'idle',
    pushToken: null,
    error: null
  })
  const sessionRef = useRef(input.session)
  const notificationsRef = useRef(input.notifications)
  sessionRef.current = input.session
  notificationsRef.current = input.notifications
  const lastRegistrationRef = useRef<{ session: SubizaSession; key: string } | null>(null)
  const { session, enabled = true, platform, projectId, appVersion, locale, timezone } = input

  useEffect(() => {
    if (!session || !enabled) {
      lastRegistrationRef.current = null
      setState({ status: 'idle', pushToken: null, error: null })
      return
    }
    // Registration is idempotent per session+device-params combination; the
    // server upserts on (workspace, platform, pushToken) anyway. A new session
    // object re-registers because the underlying contact may have changed.
    const registrationKey = `${platform}|${projectId ?? ''}|${appVersion ?? ''}|${locale ?? ''}|${timezone ?? ''}`
    const last = lastRegistrationRef.current
    if (last && last.session === session && last.key === registrationKey) return

    let cancelled = false
    setState((current) => ({ ...current, status: 'registering', error: null }))
    registerExpoPushDevice({
      session: sessionRef.current as SubizaSession,
      notifications: notificationsRef.current,
      platform,
      projectId,
      appVersion,
      locale,
      timezone
    })
      .then((result) => {
        if (cancelled) return
        if (result.registered) {
          lastRegistrationRef.current = { session, key: registrationKey }
        }
        setState(
          result.registered
            ? { status: 'registered', pushToken: result.pushToken, error: null }
            : { status: 'permission-denied', pushToken: null, error: null }
        )
      })
      .catch((error) => {
        if (!cancelled)
          setState({
            status: 'error',
            pushToken: null,
            error: error instanceof Error ? error.message : String(error)
          })
      })
    return () => {
      cancelled = true
    }
  }, [session, enabled, platform, projectId, appVersion, locale, timezone])

  return state
}
