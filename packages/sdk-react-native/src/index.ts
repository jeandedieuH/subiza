import { useEffect, useRef, useState } from 'react'

export interface NativeWidgetMessage {
  id: string
  conversationId: string
  seqNum: number
  actorType: string
  actorName?: string | null
  eventType: string
  bodyMarkdown?: string | null
  attachments?: Array<{
    id: string
    filename: string
    mimeType: string
    sizeBytes: number
    url: string
  }>
  createdAt: string
}

export interface SubizaMobileClientOptions {
  apiUrl: string
  workspaceKey?: string | undefined
  fetcher?: typeof fetch | undefined
}

export interface RegisterPushDeviceInput {
  widgetToken: string
  platform: 'ios' | 'android' | 'web'
  pushToken: string
  appVersion?: string | undefined
  locale?: string | undefined
  timezone?: string | undefined
}

/** Tiny dependency-free Expo/React Native API client. Native notification permission and
 * token acquisition remain app-owned because Expo projects choose different notification setups. */
export function createSubizaMobileClient({ apiUrl, fetcher = fetch }: SubizaMobileClientOptions) {
  const baseUrl = apiUrl.replace(/\/+$/, '')
  async function request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await fetcher(`${baseUrl}${path}`, init)
    if (!response.ok)
      throw new Error(`Subiza API ${response.status}: ${await response.text().catch(() => '')}`)
    return (await response.json()) as T
  }
  return {
    apiUrl: baseUrl,
    initWidgetSession(input: {
      workspaceId: string
      anonymousToken?: string
      userId?: string
      userHash?: string
      name?: string
      email?: string
      locale?: string
      attributes?: Record<string, unknown>
    }) {
      return request<{
        sessionToken: string
        anonymousToken: string
        contactId: string
        conversationId: string | null
        csatUrl?: string | null
        lastSeq: number
        branding: { workspaceName: string; brandColor: string; defaultLocale: string }
        messages: NativeWidgetMessage[]
      }>('/api/v1/widget/init', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input)
      })
    },
    listWidgetMessages(input: { widgetToken: string; conversationId: string }) {
      return request<{ messages: NativeWidgetMessage[] }>(
        `/api/v1/widget/conversations/${encodeURIComponent(input.conversationId)}/messages`,
        { headers: { authorization: `Bearer ${input.widgetToken}` } }
      )
    },
    async uploadWidgetAttachment(input: {
      widgetToken: string
      file: { uri: string; name: string; type: string } | Blob
      filename?: string
      mimeType?: string
    }) {
      const form = new FormData()
      if (input.file instanceof Blob) {
        form.append('file', input.file, input.filename ?? 'attachment')
      } else {
        // React Native's FormData accepts this object shape for files selected by Expo pickers.
        form.append('file', input.file as never)
      }
      const response = await request<{ attachment: { id: string } }>('/api/v1/widget/attachments', {
        method: 'POST',
        headers: { authorization: `Bearer ${input.widgetToken}` },
        body: form as never
      })
      return response
    },
    sendWidgetMessage(input: {
      widgetToken: string
      conversationId?: string
      subject?: string
      bodyMarkdown: string
      attachmentIds?: string[]
    }) {
      return request<{ conversationId: string; message: NativeWidgetMessage }>(
        '/api/v1/widget/messages',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${input.widgetToken}`
          },
          body: JSON.stringify({
            conversationId: input.conversationId,
            subject: input.subject,
            bodyMarkdown: input.bodyMarkdown,
            attachmentIds: input.attachmentIds
          })
        }
      )
    },
    registerPushDevice(input: RegisterPushDeviceInput) {
      return request<{ registered: boolean }>('/api/v1/widget/mobile/devices', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${input.widgetToken}`
        },
        body: JSON.stringify({
          platform: input.platform,
          pushToken: input.pushToken,
          appVersion: input.appVersion,
          locale: input.locale,
          timezone: input.timezone
        })
      })
    },
    evaluateProactiveTriggers(input: {
      widgetToken: string
      pageUrl?: string
      timeOnPageSeconds?: number
      events?: string[]
      attributes?: Record<string, unknown>
    }) {
      return request<{
        trigger: { id: string; messageMarkdown: string; delaySeconds: number } | null
      }>('/api/v1/widget/proactive/evaluate', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${input.widgetToken}`
        },
        body: JSON.stringify({
          pageUrl: input.pageUrl,
          timeOnPageSeconds: input.timeOnPageSeconds ?? 0,
          events: input.events ?? [],
          attributes: input.attributes ?? {}
        })
      })
    },
    submitCsat(input: { token: string; score: 1 | 2 | 3 | 4 | 5; comment?: string | undefined }) {
      return request<{ rating: { id: string; score: number } }>('/api/v1/csat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input)
      })
    }
  }
}

export type SubizaMobileClient = ReturnType<typeof createSubizaMobileClient>

export interface ExpoPushNotificationsAdapter {
  getPermissionsAsync(): Promise<{ granted: boolean }>
  requestPermissionsAsync(): Promise<{ granted: boolean }>
  getExpoPushTokenAsync(input?: { projectId?: string }): Promise<{ data: string }>
}

export interface RegisterExpoPushDeviceInput {
  client: SubizaMobileClient
  notifications: ExpoPushNotificationsAdapter
  widgetToken: string
  platform: 'ios' | 'android' | 'web'
  projectId?: string | undefined
  appVersion?: string | undefined
  locale?: string | undefined
  timezone?: string | undefined
}

/** Obtains an Expo push token through the host app's notifications module and registers it
 * with Subiza. The adapter shape avoids a hard Expo dependency in bare React Native apps. */
export async function registerExpoPushDevice({
  client,
  notifications,
  widgetToken,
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
  await client.registerPushDevice({
    widgetToken,
    platform,
    pushToken: token.data,
    appVersion,
    locale,
    timezone
  })
  return { registered: true as const, pushToken: token.data }
}

export interface PushRegistrationState {
  status: 'idle' | 'registering' | 'registered' | 'permission-denied' | 'error'
  pushToken: string | null
  error: string | null
}

/** React hook for Expo apps: pass `expo-notifications` (or a small wrapper around it) and the
 * hook performs permission/request/token registration once the widget token becomes available. */
export function useSubizaPushRegistration(
  input: Omit<RegisterExpoPushDeviceInput, 'widgetToken'> & {
    widgetToken: string | null
  }
): PushRegistrationState {
  const [state, setState] = useState<PushRegistrationState>({
    status: 'idle',
    pushToken: null,
    error: null
  })
  const clientRef = useRef(input.client)
  const notificationsRef = useRef(input.notifications)
  clientRef.current = input.client
  notificationsRef.current = input.notifications
  const lastRegisteredKeyRef = useRef<string | null>(null)
  const { widgetToken, platform, projectId, appVersion, locale, timezone } = input

  useEffect(() => {
    if (!widgetToken) {
      lastRegisteredKeyRef.current = null
      setState({ status: 'idle', pushToken: null, error: null })
      return
    }
    const registrationKey = `${widgetToken}|${platform}|${projectId ?? ''}|${appVersion ?? ''}`
    if (lastRegisteredKeyRef.current === registrationKey) return

    let cancelled = false
    setState((current) => ({ ...current, status: 'registering', error: null }))
    registerExpoPushDevice({
      client: clientRef.current,
      notifications: notificationsRef.current,
      widgetToken,
      platform,
      projectId,
      appVersion,
      locale,
      timezone
    })
      .then((result) => {
        if (cancelled) return
        if (result.registered) {
          lastRegisteredKeyRef.current = registrationKey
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
  }, [widgetToken, platform, projectId, appVersion, locale, timezone])

  return state
}
