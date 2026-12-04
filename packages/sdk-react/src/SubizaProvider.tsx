import { createContext, type ReactNode, useCallback, useContext, useEffect } from 'react'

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

type SubizaQueueFn = ((
  cmd: 'open' | 'close' | 'toggle' | 'identify',
  payload?: unknown
) => void) & {
  q?: Array<[string, unknown]>
}

interface SubizaWindow extends Window {
  SubizaSettings?: Record<string, unknown>
  Subiza?: SubizaQueueFn
}

const SubizaContext = createContext<SubizaContextValue | null>(null)

function dispatchWidgetCommand(cmd: 'open' | 'close' | 'toggle' | 'identify', payload?: unknown) {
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
  children
}: SubizaProviderProps) {
  useEffect(() => {
    if (typeof document === 'undefined' || !workspaceId) return

    const win = window as SubizaWindow
    win.SubizaSettings = {
      workspaceId,
      apiUrl,
      ...(brandColor ? { brandColor } : {}),
      ...(locale ? { locale } : {}),
      ...(userId ? { userId } : {}),
      ...(userHash ? { userHash } : {}),
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(attributes ? { attributes } : {}),
      ...(theme ? { theme } : {}),
      ...(position ? { position } : {}),
      ...(greeting ? { greeting } : {}),
      ...(subtitle ? { subtitle } : {}),
      ...(quickPrompts ? { quickPrompts } : {}),
      ...(voiceNotes !== undefined ? { voiceNotes } : {}),
      ...(sound !== undefined ? { sound } : {})
    }

    const scriptId = 'subiza-widget-loader-script'
    if (document.getElementById(scriptId)) {
      if (userId && userHash) {
        dispatchWidgetCommand('identify', { userId, userHash, name, email, attributes })
      }
      return
    }

    const script = document.createElement('script')
    script.id = scriptId
    script.type = 'module'
    script.async = true
    script.src = `${apiUrl.replace(/\/+$/, '')}/widget/loader.js`
    document.body.appendChild(script)
  }, [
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
    sound
  ])

  const open = useCallback(() => dispatchWidgetCommand('open'), [])
  const close = useCallback(() => dispatchWidgetCommand('close'), [])
  const toggle = useCallback(() => dispatchWidgetCommand('toggle'), [])
  const identify = useCallback(
    (payload: SubizaIdentifyInput) => dispatchWidgetCommand('identify', payload),
    []
  )

  return (
    <SubizaContext.Provider value={{ open, close, toggle, identify }}>
      {children}
    </SubizaContext.Provider>
  )
}

export function useSubiza(): SubizaContextValue {
  const ctx = useContext(SubizaContext)
  if (!ctx) {
    throw new Error('useSubiza must be used within a SubizaProvider')
  }
  return ctx
}
