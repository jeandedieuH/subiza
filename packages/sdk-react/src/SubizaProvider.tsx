'use client'

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef
} from 'react'

export interface SubizaProviderProps {
  workspaceId: string
  apiUrl: string
  brandColor?: string | undefined
  locale?: string | undefined
  userId?: string | undefined
  userHash?: string | undefined
  name?: string | undefined
  email?: string | undefined
  attributes?: Record<string, unknown> | undefined
  theme?: 'auto' | 'light' | 'dark' | undefined
  position?: 'right' | 'left' | undefined
  greeting?: string | undefined
  subtitle?: string | undefined
  quickPrompts?: string[] | undefined
  voiceNotes?: boolean | undefined
  sound?: boolean | undefined
  launcherText?: string | undefined
  children?: ReactNode
}

export interface SubizaIdentifyInput {
  userId: string
  userHash: string
  name?: string | undefined
  email?: string | undefined
  attributes?: Record<string, unknown> | undefined
}

export interface SubizaContextValue {
  open: () => void
  close: () => void
  toggle: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

type SubizaCommand = 'open' | 'close' | 'toggle' | 'identify'
type SubizaQueueFn = ((cmd: SubizaCommand, payload?: unknown) => void) & {
  q?: Array<[string, unknown]>
}

type WidgetSettings = Record<string, unknown>

interface SubizaWidgetModule {
  mountWidget?: (settings: WidgetSettings) => void
  destroyWidget?: () => void
}

interface SubizaWindow extends Window {
  SubizaSettings?: WidgetSettings
  Subiza?: SubizaQueueFn
}

const SubizaContext = createContext<SubizaContextValue | null>(null)

function dispatchWidgetCommand(cmd: SubizaCommand, payload?: unknown) {
  if (typeof window === 'undefined') return
  const win = window as SubizaWindow
  if (typeof win.Subiza === 'function') {
    win.Subiza(cmd, payload)
    return
  }
  const queued: SubizaQueueFn = (c, p) => {
    queued.q = queued.q ?? []
    queued.q.push([c, p])
  }
  queued.q = [[cmd, payload]]
  win.Subiza = queued
}

function buildSettingsRecord(
  props: Omit<SubizaProviderProps, 'children'>
): Record<string, unknown> {
  return {
    workspaceId: props.workspaceId,
    apiUrl: props.apiUrl,
    ...(props.brandColor ? { brandColor: props.brandColor } : {}),
    ...(props.locale ? { locale: props.locale } : {}),
    ...(props.userId ? { userId: props.userId } : {}),
    ...(props.userHash ? { userHash: props.userHash } : {}),
    ...(props.name ? { name: props.name } : {}),
    ...(props.email ? { email: props.email } : {}),
    ...(props.attributes ? { attributes: props.attributes } : {}),
    ...(props.theme ? { theme: props.theme } : {}),
    ...(props.position ? { position: props.position } : {}),
    ...(props.greeting ? { greeting: props.greeting } : {}),
    ...(props.subtitle ? { subtitle: props.subtitle } : {}),
    ...(props.quickPrompts ? { quickPrompts: props.quickPrompts } : {}),
    ...(props.voiceNotes !== undefined ? { voiceNotes: props.voiceNotes } : {}),
    ...(props.sound !== undefined ? { sound: props.sound } : {}),
    ...(props.launcherText !== undefined ? { launcherText: props.launcherText } : {})
  }
}

export function SubizaProvider({
  workspaceId,
  apiUrl,
  brandColor,
  locale,
  userId,
  userHash,
  name,
  email,
  attributes,
  theme,
  position,
  greeting,
  subtitle,
  quickPrompts,
  voiceNotes,
  sound,
  launcherText,
  children
}: SubizaProviderProps) {
  const lastIdentifyKeyRef = useRef<string | null>(null)
  const widgetModuleRef = useRef<SubizaWidgetModule | null>(null)
  const settingsPayload = useMemo(
    () =>
      buildSettingsRecord({
        workspaceId,
        apiUrl,
        brandColor,
        locale,
        userId,
        userHash,
        name,
        email,
        attributes,
        theme,
        position,
        greeting,
        subtitle,
        quickPrompts,
        voiceNotes,
        sound,
        launcherText
      }),
    [
      workspaceId,
      apiUrl,
      brandColor,
      locale,
      userId,
      userHash,
      name,
      email,
      attributes,
      theme,
      position,
      greeting,
      subtitle,
      quickPrompts,
      voiceNotes,
      sound,
      launcherText
    ]
  )

  const settingsPayloadRef = useRef(settingsPayload)
  settingsPayloadRef.current = settingsPayload

  useEffect(() => {
    if (typeof window === 'undefined') return
    const win = window as SubizaWindow
    win.SubizaSettings = settingsPayload
    widgetModuleRef.current?.mountWidget?.(settingsPayload)
  }, [settingsPayload])

  useEffect(() => {
    if (typeof window === 'undefined' || !workspaceId) return

    const win = window as SubizaWindow
    win.SubizaSettings = settingsPayloadRef.current
    let cancelled = false
    const loaderUrl = `${apiUrl.replace(/\/+$/, '')}/widget/loader.js`

    // Importing the module gives us a stable exported lifecycle API even though
    // browsers evaluate each module URL only once. Script-tag re-injection cannot
    // remount a widget after unmount; calling these exports can.
    void import(/* webpackIgnore: true */ /* @vite-ignore */ loaderUrl)
      .then((mod) => {
        const widgetModule = mod as SubizaWidgetModule
        if (cancelled) {
          // Module evaluation can auto-mount before this promise resolves. If
          // React unmounted meanwhile, immediately undo that orphaned mount.
          widgetModule.destroyWidget?.()
          return
        }
        widgetModuleRef.current = widgetModule
        if (typeof widgetModule.mountWidget === 'function') {
          widgetModule.mountWidget(settingsPayloadRef.current)
        } else if (!document.getElementById('subiza-widget-root')) {
          // Older self-hosted loaders only auto-mounted during module evaluation.
          // They can mount once, but cannot support SDK-driven remount/update;
          // surfacing that version mismatch is better than failing silently.
          console.error('[Subiza] Widget loader is outdated; upgrade the Subiza server')
        }
      })
      .catch((error) => {
        console.error('[Subiza] Failed to load widget loader', error)
      })

    return () => {
      cancelled = true
      const widgetModule = widgetModuleRef.current
      widgetModuleRef.current = null
      if (typeof widgetModule?.destroyWidget === 'function') {
        widgetModule.destroyWidget()
      } else {
        // Legacy-loader best effort only. Current loaders clean up their own
        // websocket, timers, listeners and DOM through destroyWidget().
        document.getElementById('subiza-widget-root')?.remove()
        delete win.Subiza
      }
      delete win.SubizaSettings
      lastIdentifyKeyRef.current = null
    }
  }, [workspaceId, apiUrl])

  useEffect(() => {
    if (!userId || !userHash) return
    const key = `${workspaceId}:${userId}:${userHash}:${name ?? ''}:${email ?? ''}:${JSON.stringify(attributes ?? {})}`
    if (lastIdentifyKeyRef.current === key) return
    lastIdentifyKeyRef.current = key
    dispatchWidgetCommand('identify', { userId, userHash, name, email, attributes })
  }, [workspaceId, userId, userHash, name, email, attributes])

  const open = useCallback(() => dispatchWidgetCommand('open'), [])
  const close = useCallback(() => dispatchWidgetCommand('close'), [])
  const toggle = useCallback(() => dispatchWidgetCommand('toggle'), [])
  const identify = useCallback(
    (payload: SubizaIdentifyInput) => dispatchWidgetCommand('identify', payload),
    []
  )

  const contextValue = useMemo<SubizaContextValue>(
    () => ({ open, close, toggle, identify }),
    [open, close, toggle, identify]
  )

  return <SubizaContext.Provider value={contextValue}>{children}</SubizaContext.Provider>
}

export function useSubiza(): SubizaContextValue {
  const ctx = useContext(SubizaContext)
  if (!ctx) {
    throw new Error('useSubiza must be used within a SubizaProvider')
  }
  return ctx
}
