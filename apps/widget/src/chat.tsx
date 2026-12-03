import {
  DEFAULT_BRAND_COLOR,
  getBrandForeground,
  resolveBrandColor
} from '@subiza/shared/design-tokens/contrast'
import { render } from 'preact'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { getStrings, isRtlLocale } from './i18n'
import type { SubizaIdentifyPayload, SubizaMountContext, SubizaWidgetSettings } from './loader'
import { CHAT_CSS } from './styles'

interface AttachmentItem {
  id: string
  filename: string
  mimeType: string
  sizeBytes: number
  url: string
}

interface WidgetMessage {
  id: string
  conversationId: string
  seqNum: number
  actorType: string
  actorName: string | null
  eventType: string
  bodyMarkdown: string
  attachments: AttachmentItem[]
  createdAt: string
}

interface InitResponse {
  sessionToken: string
  anonymousToken: string
  contactId: string
  merged: boolean
  conversationId: string | null
  csatUrl?: string | null
  lastSeq: number
  branding: {
    workspaceName: string
    brandColor: string
    defaultLocale: string
  }
  messages: WidgetMessage[]
}

function appendSheet(shadowRoot: ShadowRoot, cssText: string): void {
  if ('adoptedStyleSheets' in shadowRoot && typeof CSSStyleSheet !== 'undefined') {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(cssText)
    shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet]
    return
  }
  const style = document.createElement('style')
  style.textContent = cssText
  shadowRoot.appendChild(style)
}

function toWsBase(apiUrl: string): string {
  const url = new URL(apiUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.origin
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function SubizaChatApp({ ctx }: { ctx: SubizaMountContext }) {
  const apiUrl = (ctx.settings.apiUrl ?? window.location.origin).replace(/\/+$/, '')
  const anonStorageKey = `subiza_anon_${ctx.settings.workspaceId}`

  const [isOpen, setIsOpen] = useState(ctx.isOpen())
  const [settings, setSettings] = useState<SubizaWidgetSettings>(ctx.settings)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [csatUrl, setCsatUrl] = useState<string | null>(null)
  const [branding, setBranding] = useState({
    workspaceName: 'Support',
    brandColor: ctx.settings.brandColor ?? DEFAULT_BRAND_COLOR,
    defaultLocale: ctx.settings.locale ?? 'en'
  })
  const [messages, setMessages] = useState<WidgetMessage[]>([])
  const [draft, setDraft] = useState('')
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentItem[]>([])
  const [isSending, setIsSending] = useState(false)
  const [isSupportTyping, setIsSupportTyping] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const lastSeqRef = useRef(0)
  const wsRef = useRef<WebSocket | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const typingTimerRef = useRef<number | null>(null)

  const locale = settings.locale ?? branding.defaultLocale
  const strings = getStrings(locale)
  const rtl = isRtlLocale(locale)

  const initSession = useCallback(
    async (activeSettings: SubizaWidgetSettings) => {
      try {
        setErrorText(null)
        const storedAnon = localStorage.getItem(anonStorageKey) ?? undefined
        const res = await fetch(`${apiUrl}/api/v1/widget/init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: activeSettings.workspaceId,
            ...(storedAnon ? { anonymousToken: storedAnon } : {}),
            ...(activeSettings.userId ? { userId: activeSettings.userId } : {}),
            ...(activeSettings.userHash ? { userHash: activeSettings.userHash } : {}),
            ...(activeSettings.name ? { name: activeSettings.name } : {}),
            ...(activeSettings.email ? { email: activeSettings.email } : {}),
            ...(activeSettings.locale ? { locale: activeSettings.locale } : {}),
            ...(activeSettings.attributes ? { attributes: activeSettings.attributes } : {})
          })
        })
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(errBody?.error ?? `Init failed (${res.status})`)
        }
        const data = (await res.json()) as InitResponse
        localStorage.setItem(anonStorageKey, data.anonymousToken)
        setSessionToken(data.sessionToken)
        setConversationId(data.conversationId)
        setCsatUrl(data.csatUrl ?? null)
        setBranding(data.branding)
        setMessages(data.messages)
        lastSeqRef.current = data.lastSeq

        const wrap = ctx.shadowRoot.querySelector('.sbz-wrap') as HTMLElement | null
        if (wrap) {
          const brandColor = resolveBrandColor(
            activeSettings.brandColor ?? data.branding.brandColor
          )
          wrap.style.setProperty('--sbz-brand', brandColor)
          wrap.style.setProperty('--sbz-brand-fg', getBrandForeground(brandColor))
          if (isRtlLocale(activeSettings.locale ?? data.branding.defaultLocale)) {
            wrap.setAttribute('dir', 'rtl')
          } else {
            wrap.removeAttribute('dir')
          }
        }
      } catch (err) {
        setErrorText(err instanceof Error ? err.message : 'Unable to connect')
      }
    },
    [anonStorageKey, apiUrl, ctx.shadowRoot]
  )

  useEffect(() => {
    ctx.onOpenChange((nextOpen) => setIsOpen(nextOpen))
    ctx.onIdentify((payload: SubizaIdentifyPayload) => {
      const updated: SubizaWidgetSettings = {
        ...ctx.settings,
        userId: payload.userId,
        userHash: payload.userHash,
        ...(payload.name ? { name: payload.name } : {}),
        ...(payload.email ? { email: payload.email } : {}),
        ...(payload.attributes ? { attributes: payload.attributes } : {})
      }
      setSettings(updated)
      void initSession(updated)
    })
  }, [ctx, initSession])

  useEffect(() => {
    void initSession(settings)
  }, [initSession, settings])

  // Track iOS/mobile virtual keyboard viewport height cleanly
  useEffect(() => {
    const vv = window.visualViewport
    const wrap = ctx.shadowRoot.querySelector('.sbz-wrap') as HTMLElement | null
    if (!vv || !wrap) return
    const syncHeight = () => wrap.style.setProperty('--sbz-vh', `${vv.height}px`)
    syncHeight()
    vv.addEventListener('resize', syncHeight)
    return () => vv.removeEventListener('resize', syncHeight)
  }, [ctx.shadowRoot])

  useEffect(() => {
    if (!sessionToken) return
    let disposed = false
    let attempt = 0
    let reconnectTimer: number | null = null

    const connect = () => {
      if (disposed) return
      const ws = new WebSocket(
        `${toWsBase(apiUrl)}/ws/widget?token=${encodeURIComponent(sessionToken)}`
      )
      wsRef.current = ws

      ws.addEventListener('open', () => {
        attempt = 0
        setWsConnected(true)
        ws.send(JSON.stringify({ type: 'sync', lastSeq: lastSeqRef.current }))
      })

      ws.addEventListener('message', (evt) => {
        try {
          const data = JSON.parse(String(evt.data)) as {
            type: string
            message?: WidgetMessage
            events?: WidgetMessage[]
            lastSeq?: number
            typers?: Array<{ actorType: string }>
            conversationId?: string
          }

          if (data.type === 'timeline.event.created' && data.message) {
            const incoming = data.message
            lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seqNum)
            setConversationId((prev) => prev ?? incoming.conversationId)
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            )
            setIsSupportTyping(false)
          } else if (data.type === 'sync.batch' && Array.isArray(data.events)) {
            if (typeof data.lastSeq === 'number') {
              lastSeqRef.current = Math.max(lastSeqRef.current, data.lastSeq)
            }
            const incomingEvents = data.events
            if (incomingEvents.length > 0) {
              setMessages((prev) => {
                const seen = new Set(prev.map((m) => m.id))
                const next = [...prev]
                for (const item of incomingEvents) {
                  if (!seen.has(item.id)) next.push(item)
                }
                return next.sort((a, b) => a.seqNum - b.seqNum)
              })
            }
          } else if (data.type === 'presence.typing') {
            const agentTyping = (data.typers ?? []).some((t) => t.actorType === 'agent')
            setIsSupportTyping(agentTyping)
          }
        } catch {
          // Ignore malformed WS frames
        }
      })

      ws.addEventListener('close', () => {
        setWsConnected(false)
        wsRef.current = null
        if (disposed) return
        const delay = Math.min(15_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 400)
        attempt += 1
        reconnectTimer = window.setTimeout(connect, delay)
      })
    }

    connect()
    return () => {
      disposed = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      wsRef.current?.close()
    }
  }, [apiUrl, sessionToken])

  useEffect(() => {
    if (!sessionToken) return
    const started = Date.now()
    const key = `subiza_proactive_${ctx.settings.workspaceId}`
    const timer = window.setInterval(async () => {
      if (localStorage.getItem(key)) return
      try {
        const res = await fetch(`${apiUrl}/api/v1/widget/proactive/evaluate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify({
            pageUrl: location.href,
            timeOnPageSeconds: Math.floor((Date.now() - started) / 1000),
            events: [],
            attributes: ctx.settings.attributes ?? {}
          })
        })
        const data = (await res.json()) as {
          trigger: { id: string; messageMarkdown: string; delaySeconds: number } | null
        }
        if (!data.trigger) return
        localStorage.setItem(key, data.trigger.id)
        window.setTimeout(() => {
          setMessages((prev) => [
            ...prev,
            {
              id: `proactive-${data.trigger?.id}`,
              conversationId: conversationId ?? '',
              seqNum: -1,
              actorType: 'system',
              actorName: 'Support',
              eventType: 'message',
              bodyMarkdown: data.trigger?.messageMarkdown ?? '',
              attachments: [],
              createdAt: new Date().toISOString()
            }
          ])
          ctx.setOpen(true)
        }, data.trigger.delaySeconds * 1000)
        window.clearInterval(timer)
      } catch {}
    }, 5000)
    return () => window.clearInterval(timer)
  }, [apiUrl, conversationId, ctx, sessionToken])

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, isOpen, isSupportTyping])

  const sendTypingFrame = (isTyping: boolean) => {
    if (!conversationId || wsRef.current?.readyState !== WebSocket.OPEN) return
    wsRef.current.send(JSON.stringify({ type: 'presence.typing', conversationId, isTyping }))
  }

  const handleDraftInput = (value: string) => {
    setDraft(value)
    sendTypingFrame(value.trim().length > 0)
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current)
    typingTimerRef.current = window.setTimeout(() => sendTypingFrame(false), 3000)
  }

  const handleUploadFile = async (file: File) => {
    if (!sessionToken) return
    const form = new FormData()
    form.append('file', file)
    try {
      setErrorText(null)
      const res = await fetch(`${apiUrl}/api/v1/widget/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
        body: form
      })
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(errBody?.error ?? 'Upload failed')
      }
      const data = (await res.json()) as { attachment: AttachmentItem }
      setPendingAttachments((prev) => [...prev, data.attachment])
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Upload failed')
    }
  }

  const handleSubmit = async (e: Event) => {
    e.preventDefault()
    const bodyMarkdown = draft.trim()
    if (!bodyMarkdown || !sessionToken || isSending) return

    setIsSending(true)
    setErrorText(null)
    sendTypingFrame(false)

    try {
      const res = await fetch(`${apiUrl}/api/v1/widget/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`
        },
        body: JSON.stringify({
          ...(conversationId ? { conversationId } : {}),
          bodyMarkdown,
          ...(pendingAttachments.length > 0
            ? { attachmentIds: pendingAttachments.map((a) => a.id) }
            : {})
        })
      })
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(errBody?.error ?? `Send failed (${res.status})`)
      }
      const data = (await res.json()) as { conversationId: string; message: WidgetMessage }
      setConversationId(data.conversationId)
      lastSeqRef.current = Math.max(lastSeqRef.current, data.message.seqNum)
      setMessages((prev) =>
        prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
      )
      setDraft('')
      setPendingAttachments([])
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to send message')
    } finally {
      setIsSending(false)
    }
  }

  if (!isOpen) return null

  return (
    <section class="sbz-panel" dir={rtl ? 'rtl' : 'ltr'} aria-label={branding.workspaceName}>
      <header class="sbz-head">
        <div>
          <p class="sbz-head-title">{branding.workspaceName}</p>
          <p class="sbz-head-sub">
            {wsConnected ? strings.online : strings.offline} · {strings.subtitle}
          </p>
        </div>
        <button
          type="button"
          class="sbz-close"
          aria-label={strings.close}
          onClick={() => ctx.setOpen(false)}
        >
          ×
        </button>
      </header>

      <div class="sbz-body" ref={listRef}>
        {messages.length === 0 ? (
          <div class="sbz-msg sbz-msg-agent">
            {strings.greeting}! {strings.subtitle}.
          </div>
        ) : null}

        {messages.map((msg) => {
          const isContact = msg.actorType === 'contact'
          return (
            <div key={msg.id} class={`sbz-msg ${isContact ? 'sbz-msg-contact' : 'sbz-msg-agent'}`}>
              <div>{msg.bodyMarkdown}</div>
              {msg.attachments.map((att) => (
                <a
                  key={att.id}
                  class="sbz-att"
                  href={`${apiUrl}${att.url}?token=${encodeURIComponent(sessionToken ?? '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  📎 {att.filename}
                </a>
              ))}
              <span class="sbz-meta">
                {msg.actorName ?? (isContact ? 'You' : 'Support')} · {formatTime(msg.createdAt)}
              </span>
            </div>
          )
        })}

        {isSupportTyping ? <div class="sbz-typing">{strings.typing}</div> : null}
      </div>

      <footer class="sbz-foot">
        {errorText ? <div class="sbz-err">{errorText}</div> : null}
        {pendingAttachments.length > 0 ? (
          <div class="sbz-chips">
            {pendingAttachments.map((att) => (
              <span key={att.id} class="sbz-chip">
                {att.filename}
                <button
                  type="button"
                  onClick={() =>
                    setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {csatUrl ? (
          <a class="sbz-att" href={csatUrl} target="_blank" rel="noreferrer">
            Rate support
          </a>
        ) : null}
        <form class="sbz-form" onSubmit={handleSubmit}>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            onChange={(e) => {
              const file = (e.currentTarget as HTMLInputElement).files?.[0]
              if (file) void handleUploadFile(file)
              ;(e.currentTarget as HTMLInputElement).value = ''
            }}
          />
          <button
            type="button"
            class="sbz-icon-btn"
            aria-label={strings.attach}
            onClick={() => fileInputRef.current?.click()}
          >
            +
          </button>
          <textarea
            class="sbz-input"
            rows={1}
            placeholder={strings.placeholder}
            value={draft}
            onInput={(e) => handleDraftInput((e.currentTarget as HTMLTextAreaElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSubmit(e)
              }
            }}
          />
          <button
            type="submit"
            class="sbz-btn"
            disabled={isSending || !draft.trim() || !sessionToken}
          >
            {strings.send}
          </button>
        </form>
        <div class="sbz-brand-foot">{strings.poweredBy}</div>
      </footer>
    </section>
  )
}

export function mountSubizaChat(ctx: SubizaMountContext): void {
  appendSheet(ctx.shadowRoot, CHAT_CSS)
  render(<SubizaChatApp ctx={ctx} />, ctx.panelMount)
}
