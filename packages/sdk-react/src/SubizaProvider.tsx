'use client'

import {
  type SubizaIdentifyInput as CoreSubizaIdentifyInput,
  mountSubizaWidget,
  type SubizaEmbedController,
  type SubizaEmbedOptions,
  type SubizaEmbedUpdate
} from '@subiza/core/embed'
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
  hideLauncher?: boolean | undefined
  children?: ReactNode
}

export type SubizaIdentifyInput = CoreSubizaIdentifyInput

export interface SubizaContextValue {
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

const SubizaContext = createContext<SubizaContextValue | null>(null)

type EmbedProps = Omit<SubizaProviderProps, 'children'>

function buildEmbedOptions(props: EmbedProps): SubizaEmbedOptions {
  return {
    workspaceId: props.workspaceId,
    apiUrl: props.apiUrl,
    brandColor: props.brandColor,
    locale: props.locale,
    userId: props.userId,
    userHash: props.userHash,
    name: props.name,
    email: props.email,
    attributes: props.attributes,
    theme: props.theme,
    position: props.position,
    greeting: props.greeting,
    subtitle: props.subtitle,
    quickPrompts: props.quickPrompts,
    voiceNotes: props.voiceNotes,
    sound: props.sound,
    launcherText: props.launcherText,
    hideLauncher: props.hideLauncher
  }
}

function buildEmbedUpdate(options: SubizaEmbedOptions): SubizaEmbedUpdate {
  return {
    brandColor: options.brandColor,
    locale: options.locale,
    userId: options.userId,
    userHash: options.userHash,
    name: options.name,
    email: options.email,
    attributes: options.attributes,
    theme: options.theme,
    position: options.position,
    greeting: options.greeting,
    subtitle: options.subtitle,
    quickPrompts: options.quickPrompts,
    voiceNotes: options.voiceNotes,
    sound: options.sound,
    launcherText: options.launcherText,
    hideLauncher: options.hideLauncher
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
  hideLauncher,
  children
}: SubizaProviderProps) {
  const lastIdentifyKeyRef = useRef<string | null>(null)
  const controllerRef = useRef<SubizaEmbedController | null>(null)
  const skipInitialUpdateRef = useRef(true)
  const embedOptions = useMemo(
    () =>
      buildEmbedOptions({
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
        hideLauncher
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
      launcherText,
      hideLauncher
    ]
  )

  const embedOptionsRef = useRef(embedOptions)
  embedOptionsRef.current = embedOptions

  useEffect(() => {
    if (typeof window === 'undefined' || !workspaceId || !apiUrl) return

    const controller = mountSubizaWidget(embedOptionsRef.current)
    controllerRef.current = controller
    skipInitialUpdateRef.current = true

    return () => {
      controller.destroy()
      if (controllerRef.current === controller) controllerRef.current = null
      lastIdentifyKeyRef.current = null
    }
  }, [workspaceId, apiUrl])

  useEffect(() => {
    if (skipInitialUpdateRef.current) {
      skipInitialUpdateRef.current = false
      return
    }
    controllerRef.current?.update(buildEmbedUpdate(embedOptions))
  }, [embedOptions])

  useEffect(() => {
    if (!controllerRef.current) return
    if (!userId || !userHash) {
      lastIdentifyKeyRef.current = null
      return
    }
    const key = `${workspaceId}:${apiUrl}:${userId}:${userHash}:${name ?? ''}:${email ?? ''}:${JSON.stringify(attributes ?? {})}`
    if (lastIdentifyKeyRef.current === key) return
    lastIdentifyKeyRef.current = key
    controllerRef.current.identify({ userId, userHash, name, email, attributes })
  }, [workspaceId, apiUrl, userId, userHash, name, email, attributes])

  const open = useCallback(() => controllerRef.current?.open(), [])
  const close = useCallback(() => controllerRef.current?.close(), [])
  const toggle = useCallback(() => controllerRef.current?.toggle(), [])
  const hide = useCallback(() => controllerRef.current?.hide(), [])
  const show = useCallback(() => controllerRef.current?.show(), [])
  const identify = useCallback(
    (payload: SubizaIdentifyInput) => controllerRef.current?.identify(payload),
    []
  )

  const contextValue = useMemo<SubizaContextValue>(
    () => ({ open, close, toggle, hide, show, identify }),
    [open, close, toggle, hide, show, identify]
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
