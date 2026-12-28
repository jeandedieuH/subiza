import {
  getAccessibleBrandText,
  getBrandForeground,
  resolveBrandColor
} from '@subiza/shared/design-tokens/contrast'
import { createComposer } from './components/composer'
import { createHeader } from './components/header'
import type { createMessageItem } from './components/message-item'
import type { TabsState, WidgetTab } from './components/tabs'
import { EN_STRINGS, isRtlLocale, loadLocaleStrings } from './i18n'
import { el } from './lib/dom'
import { apiJson, formatDayLabel, HttpError, loadWidgetChunk } from './lib/helpers'
import { appendSheet } from './lib/sheet'
import { CHAT_CSS } from './styles/chat'
import type {
  AttachmentItem,
  InitResponse,
  SubizaChatController,
  SubizaIdentifyPayload,
  SubizaMountContext,
  SubizaWidgetSettings,
  WidgetMessage,
  WidgetStrings
} from './types'

function toWsBase(apiUrl: string): string {
  const url = new URL(apiUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.origin
}

export function mountSubizaChat(ctx: SubizaMountContext): SubizaChatController {
  appendSheet(ctx.shadowRoot, CHAT_CSS, 'chat')

  let settings: SubizaWidgetSettings = ctx.settings
  const apiUrl = (settings.apiUrl ?? window.location.origin).replace(/\/+$/, '')
  const anonKey = `subiza_anon_${settings.workspaceId}`
  const draftKey = `subiza_draft_${settings.workspaceId}`

  let isOpen = ctx.isOpen()
  let sessionToken: string | null = null
  let conversationId: string | null = null
  let csatUrl: string | null = null
  let branding: InitResponse['branding'] = {
    workspaceName: 'Support',
    brandColor: settings.brandColor ?? '#D6A829',
    defaultLocale: settings.locale ?? 'en'
  }
  let hasServerBranding = false
  let messages: WidgetMessage[] = []
  let replyToMessage: WidgetMessage | null = null
  let lastReadSeqSent = 0
  let draft = ''
  try {
    draft = sessionStorage.getItem(draftKey) ?? ''
  } catch {}
  let pendingAttachments: AttachmentItem[] = []
  let isSending = false
  let isUploading = false
  let isSupportTyping = false
  let wsConnected = false
  let supportOnline = false
  let errorText: string | null = null
  let strings: WidgetStrings = EN_STRINGS
  let isExpanded = false
  let isDark =
    settings.theme === 'dark' ||
    (settings.theme !== 'light' &&
      (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false))
  let isMuted = settings.sound === false
  let unreadCount = 0
  let lastSeq = 0
  let ws: WebSocket | null = null
  let reconnectTimer: number | null = null
  let typingTimer: number | null = null
  let supportTypingTimer: number | null = null
  let pingTimer: number | null = null
  const proactiveTimers = new Set<number>()
  const trackedEvents: string[] = []
  let poller: { stop: () => void; track: (ev: string) => void; clearTeaser: () => void } | undefined
  let cleanupCsat: (() => void) | undefined
  let activeCsatUrl: string | null = null
  let helpLocale = ''
  let activeTab: WidgetTab = 'chat'
  let chatTabUnread = false
  const hasArticles = () => Boolean(branding.hasPublicArticles)
  let messageItemFactory: typeof createMessageItem | null = null
  let messageItemPromise: Promise<void> | null = null
  const ensureMessageItem = (): Promise<void> => {
    if (messageItemFactory) return Promise.resolve()
    if (messageItemPromise) return messageItemPromise
    messageItemPromise = loadWidgetChunk<{ createMessageItem: typeof createMessageItem }>(
      ctx.moduleBaseUrl,
      'extras.js'
    )
      .then((mod) => {
        messageItemFactory = mod.createMessageItem
        if (!disposed) renderBody()
      })
      .catch(() => {
        messageItemPromise = null
      })
    return messageItemPromise
  }
  const helpHost = el('div', { class: 'sbz-articles' })
  const prechatHost = el('div', { class: 'sbz-welcome', hidden: true })
  const followUpHost = el('div', { hidden: true })
  let pendingInit: Promise<void> | null = null
  let disposed = false

  const renderedMsgs = new Map<
    string,
    { root: HTMLElement; dayKey: string; isGrouped: boolean; destroy: () => void }
  >()

  // Decorate launcher button with close glyph & unread pill
  const launcher = ctx.shadowRoot.querySelector('.sbz-launcher')
  const badgeEl = el('span', { class: 'sbz-badge', hidden: true })
  if (launcher && !launcher.querySelector('.sbz-ic-close')) {
    launcher.append(
      el('span', { class: 'sbz-ic-close', text: '×', attrs: { 'aria-hidden': 'true' } }),
      badgeEl
    )
  }

  // While unread messages wait on a closed widget, the host tab title carries
  // the count — the only channel that reaches a visitor on another tab.
  let titleBase: string | null = null
  const syncTitleBadge = () => {
    if (unreadCount > 0 && !isOpen) {
      if (titleBase === null) titleBase = document.title
      document.title = `(${unreadCount}) ${titleBase}`
    } else if (titleBase !== null) {
      document.title = titleBase
      titleBase = null
    }
  }

  const setUnread = (count: number) => {
    const prev = unreadCount
    unreadCount = count
    badgeEl.hidden = count <= 0
    badgeEl.textContent = count > 9 ? '9+' : count > 0 ? String(count) : ''
    if (count > prev && count > 0) {
      // Restart the pop keyframes so repeat arrivals stay noticeable.
      badgeEl.classList.remove('sbz-badge-pop')
      void badgeEl.offsetWidth
      badgeEl.classList.add('sbz-badge-pop')
    }
    syncTitleBadge()
  }

  // Mirror the server's contact-read set exactly: public agent/ai_agent events
  // the visitor has not read yet.
  const countUnreadSupport = (list: WidgetMessage[]) =>
    list.filter((m) => (m.actorType === 'agent' || m.actorType === 'ai_agent') && !m.readAt).length

  const wrapEl = ctx.shadowRoot.querySelector('.sbz-wrap') as HTMLElement | null
  const resolveActiveBrand = () =>
    resolveBrandColor(
      settings.brandColor ??
        (hasServerBranding
          ? branding.brandColor
          : wrapEl?.style.getPropertyValue('--sbz-brand') || branding.brandColor)
    )
  const syncBrand = () => {
    if (!wrapEl) return
    const brand = resolveActiveBrand()
    const surfaceBg = isDark ? '#1E1E22' : '#FFFFFF'
    // Derive exact WCAG foreground and accent-text colors for the active surface mode.
    wrapEl.style.setProperty('--sbz-brand-fg', getBrandForeground(brand))
    wrapEl.style.setProperty('--sbz-brand-text', getAccessibleBrandText(brand, surfaceBg))
  }
  const resolveActivePosition = () =>
    settings.position ??
    (hasServerBranding
      ? branding.position
      : wrapEl?.classList.contains('sbz-left')
        ? 'left'
        : undefined) ??
    'right'
  const syncWrap = () => {
    wrapEl?.classList.toggle('sbz-dark', isDark)
    wrapEl?.classList.toggle('sbz-left', resolveActivePosition() === 'left')
    const vv = window.visualViewport
    if (vv && wrapEl) wrapEl.style.setProperty('--sbz-vh', `${vv.height}px`)
    syncBrand()
  }
  syncWrap()
  window.visualViewport?.addEventListener('resize', syncWrap)

  const header = createHeader({
    shadowRoot: ctx.shadowRoot,
    moduleBaseUrl: ctx.moduleBaseUrl,
    onToggleExpand: () => {
      isExpanded = !isExpanded
      renderPanel()
    },
    onToggleTheme: () => {
      isDark = !isDark
      syncWrap()
      renderHeader()
    },
    onToggleMute: () => {
      isMuted = !isMuted
      renderHeader()
    },
    onExport: () => {
      void loadWidgetChunk<{
        exportTranscriptMarkdown: (n: string, m: WidgetMessage[]) => void
      }>(ctx.moduleBaseUrl, 'extras.js').then((m) =>
        m.exportTranscriptMarkdown(branding.workspaceName, messages)
      )
    },
    onClose: () => ctx.setOpen(false)
  })

  const bodyEl = el('div', {
    class: 'sbz-body',
    attrs: { 'aria-live': 'polite' },
    on: {
      scroll: () => {
        if (bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 60) {
          jumpBtn.hidden = true
        }
      }
    }
  })

  const typingBubble = el(
    'div',
    { class: 'sbz-typing-bubble', hidden: true },
    el('span', { class: 'sbz-dots' }, el('span'), el('span'), el('span')),
    el('span', { text: strings.typing })
  )
  const csatHost = el('div')
  const jumpBtn = el('button', {
    type: 'button',
    class: 'sbz-jump',
    hidden: true,
    on: {
      click: () => {
        bodyEl.scrollTop = bodyEl.scrollHeight
        jumpBtn.hidden = true
      }
    }
  })

  const errEl = el('div', { class: 'sbz-err', hidden: true })
  const brandFootEl = el('div', { class: 'sbz-brand-foot', text: strings.poweredBy })

  const sendTyping = (typing: boolean) => {
    if (!conversationId || ws?.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ type: 'presence.typing', conversationId, isTyping: typing }))
  }

  const sendReadReceipt = () => {
    if (activeTab !== 'chat' || !conversationId || !isOpen || ws?.readyState !== WebSocket.OPEN)
      return
    const maxSupportSeq = messages.reduce(
      (max, msg) => (msg.actorType !== 'contact' ? Math.max(max, msg.seqNum) : max),
      0
    )
    if (maxSupportSeq <= 0 || maxSupportSeq <= lastReadSeqSent) return
    lastReadSeqSent = maxSupportSeq
    ws.send(JSON.stringify({ type: 'message.read', conversationId, seqNum: maxSupportSeq }))
  }

  const clearReply = () => {
    replyToMessage = null
    renderFoot()
  }

  const clearSupportTyping = () => {
    if (supportTypingTimer !== null) {
      window.clearTimeout(supportTypingTimer)
      supportTypingTimer = null
    }
    isSupportTyping = false
  }

  const withTokenRetry = async <T>(run: (token: string) => Promise<T>): Promise<T> => {
    if (!sessionToken) {
      await initSession(settings)
    }
    const token = sessionToken
    if (!token) throw new Error(strings.sessionUnavailable)
    try {
      return await run(token)
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) {
        await initSession(settings)
        if (!sessionToken) throw err
        return run(sessionToken)
      }
      throw err
    }
  }

  const uploadFile = async (file: File): Promise<AttachmentItem | null> => {
    if (!sessionToken) return null
    const form = new FormData()
    form.append('file', file)
    isUploading = true
    errorText = null
    renderFoot()
    try {
      const data = await withTokenRetry((tok) =>
        apiJson<{ attachment: AttachmentItem }>(`${apiUrl}/api/v1/widget/attachments`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
          body: form
        })
      )
      if (!file.name.startsWith('voice-note-')) {
        pendingAttachments = [...pendingAttachments, data.attachment]
      }
      return data.attachment
    } catch (err) {
      errorText = err instanceof Error ? err.message : strings.uploadFailed
      return null
    } finally {
      isUploading = false
      renderFoot()
    }
  }

  const sendPayload = async (
    bodyText: string,
    attachmentIds: string[],
    interactiveSubmission?: { formId: string; values: Record<string, string> }
  ) => {
    if (
      (!bodyText && attachmentIds.length === 0 && !interactiveSubmission) ||
      !sessionToken ||
      isSending
    )
      return
    isSending = true
    errorText = null
    if (typingTimer !== null) {
      window.clearTimeout(typingTimer)
      typingTimer = null
    }
    sendTyping(false)
    renderFoot()

    try {
      if (pendingInit) await pendingInit
      const data = await withTokenRetry((tok) =>
        apiJson<{ conversationId: string; message: WidgetMessage }>(
          `${apiUrl}/api/v1/widget/messages`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${tok}`
            },
            body: JSON.stringify({
              conversationId: conversationId || undefined,
              bodyMarkdown: bodyText,
              attachmentIds: attachmentIds.length ? attachmentIds : undefined,
              interactiveSubmission,
              replyToEventId: replyToMessage?.id
            })
          }
        )
      )
      conversationId = data.conversationId
      lastSeq = Math.max(lastSeq, data.message.seqNum)
      if (!messages.some((m) => m.id === data.message.id)) {
        messages = [...messages, data.message]
      }
      draft = ''
      composer.setDraft('')
      try {
        sessionStorage.removeItem(draftKey)
      } catch {}
      pendingAttachments = []
      replyToMessage = null
      renderBody()
      renderHeader()
    } catch (err) {
      errorText = err instanceof Error ? err.message : strings.sendFailed
    } finally {
      isSending = false
      renderFoot()
    }
  }

  const composer = createComposer({
    initialDraft: draft,
    shadowRoot: ctx.shadowRoot,
    moduleBaseUrl: ctx.moduleBaseUrl,
    onDraftChange: (val) => {
      draft = val
      try {
        if (val) sessionStorage.setItem(draftKey, val)
        else sessionStorage.removeItem(draftKey)
      } catch {}
      const active = val.trim().length > 0
      sendTyping(active)
      if (typingTimer !== null) {
        window.clearTimeout(typingTimer)
        typingTimer = null
      }
      if (active) {
        typingTimer = window.setTimeout(() => {
          typingTimer = null
          sendTyping(false)
        }, 3000)
      }
    },
    onUploadFile: uploadFile,
    onClearReply: clearReply,
    onRemoveAttachment: (id) => {
      pendingAttachments = pendingAttachments.filter((a) => a.id !== id)
      renderFoot()
    },
    onSend: async (extraIds) => {
      const allIds = [...pendingAttachments.map((a) => a.id), ...(extraIds ?? [])]
      await sendPayload(draft.trim(), allIds)
    },
    onError: (msg) => {
      errorText = msg
      renderFoot()
    }
  })

  const footEl = el('footer', { class: 'sbz-foot' }, errEl, composer.root, brandFootEl)
  const tabsHost = el('div', { hidden: true })
  let tabsCtrl: { root: HTMLElement; update: (state: TabsState) => void } | null = null
  let tabsPromise: Promise<void> | null = null
  const panel = el(
    'section',
    {
      class: 'sbz-panel',
      hidden: !isOpen,
      on: {
        dragover: (e) => {
          if (activeTab !== 'chat') return
          e.preventDefault()
          panel.classList.add('sbz-drag')
        },
        dragleave: (e) => {
          if (e.currentTarget === e.target) panel.classList.remove('sbz-drag')
        },
        drop: (e) => {
          if (activeTab !== 'chat') return
          e.preventDefault()
          panel.classList.remove('sbz-drag')
          const file = (e as DragEvent).dataTransfer?.files?.[0]
          if (file) void uploadFile(file)
        }
      }
    },
    header.root,
    tabsHost,
    bodyEl,
    footEl
  )
  ctx.panelMount.replaceChildren(panel)

  const activeLocale = () => settings.locale ?? branding.defaultLocale

  const updateSettings = (next: SubizaWidgetSettings) => {
    if (disposed) return
    const previousLocale = activeLocale()
    const previousTheme = settings.theme
    const previousSound = settings.sound
    settings = { ...next }

    // Manual header toggles remain sticky until the embedder actually changes
    // the corresponding setting; then the embedder-owned value wins again.
    if (next.theme !== previousTheme) {
      isDark =
        next.theme === 'dark' ||
        (next.theme !== 'light' &&
          (window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false))
    }
    if (next.sound !== previousSound) isMuted = next.sound === false

    ctx.applyBrand(resolveActiveBrand())
    syncWrap()
    renderPanel()
    const nextLocale = activeLocale()
    if (nextLocale !== previousLocale) void syncLocale(nextLocale)
  }

  const renderHeader = () => {
    header.update({
      workspaceName: branding.workspaceName,
      logoUrl: branding.logoUrl,
      subtitle: settings.subtitle ?? strings.subtitle,
      wsConnected,
      supportOnline,
      isExpanded,
      isDark,
      isMuted,
      canExport: messages.length > 0,
      strings
    })
  }

  const renderTabs = () => {
    if (!hasArticles()) {
      tabsHost.hidden = true
      tabsCtrl?.update({ activeTab, visible: false, hasUnreadChat: false, strings })
      return
    }
    if (tabsCtrl) {
      tabsHost.hidden = false
      tabsCtrl.update({ activeTab, visible: true, hasUnreadChat: chatTabUnread, strings })
      return
    }
    if (!tabsPromise) {
      tabsPromise = loadWidgetChunk<{
        createTabs: (o: { shadowRoot: ShadowRoot; onSelect: (tab: WidgetTab) => void }) => {
          root: HTMLElement
          update: (state: TabsState) => void
        }
      }>(ctx.moduleBaseUrl, 'help.js')
        .then((mod) => {
          if (disposed) return
          tabsCtrl = mod.createTabs({ shadowRoot: ctx.shadowRoot, onSelect: selectTab })
          tabsHost.replaceChildren(tabsCtrl.root)
          renderTabs()
        })
        .catch(() => {
          tabsPromise = null
        })
    }
  }

  const selectTab = (next: WidgetTab) => {
    const target: WidgetTab = hasArticles() ? next : 'chat'
    if (target === activeTab) return
    activeTab = target
    if (activeTab === 'chat') chatTabUnread = false
    renderPanel()
    bodyEl.scrollTop = activeTab === 'articles' ? 0 : bodyEl.scrollHeight
  }

  const ensureHelpLoaded = () => {
    if (activeTab !== 'articles' || !hasArticles()) return
    const loc = activeLocale()
    const key = `${loc}:${strings.greeting}`
    if (helpLocale === key) return
    helpLocale = key
    if (!helpHost.hasChildNodes()) {
      helpHost.replaceChildren(
        el('p', {
          class: 'sbz-welcome-sub',
          text: strings.helpLoading ?? 'Loading…'
        })
      )
    }
    void loadWidgetChunk<{
      createHelpSearch: (o: {
        apiUrl: string
        workspace: string
        locale: string
        articleBaseUrl: string
        shadowRoot: ShadowRoot
        moduleBaseUrl?: string
        strings?: Partial<WidgetStrings>
        onStartChat?: (prefill?: string) => void
        onUnavailable?: () => void
      }) => HTMLElement
    }>(ctx.moduleBaseUrl, 'help.js')
      .then((mod) => {
        if (disposed || helpLocale !== key) return
        helpHost.replaceChildren(
          mod.createHelpSearch({
            apiUrl,
            workspace: settings.workspaceId,
            locale: loc,
            articleBaseUrl: apiUrl,
            shadowRoot: ctx.shadowRoot,
            moduleBaseUrl: ctx.moduleBaseUrl,
            strings,
            onStartChat: (prefill) => {
              if (prefill && !draft) {
                draft = prefill
                composer.setDraft(prefill)
              }
              activeTab = 'chat'
              chatTabUnread = false
              renderPanel()
              composer.root.querySelector('textarea')?.focus()
            },
            onUnavailable: () => {
              if (disposed) return
              branding = { ...branding, hasPublicArticles: false }
              activeTab = 'chat'
              renderPanel()
            }
          })
        )
      })
      .catch(() => {
        if (helpLocale === key) helpLocale = ''
      })
  }

  const renderFoot = () => {
    if (activeTab === 'articles') {
      errEl.hidden = true
      composer.root.hidden = true
      brandFootEl.hidden = Boolean(branding.hidePoweredBy)
      brandFootEl.textContent = strings.poweredBy
      footEl.classList.add('sbz-foot-compact')
      footEl.hidden = Boolean(branding.hidePoweredBy)
      return
    }
    footEl.hidden = false
    footEl.classList.remove('sbz-foot-compact')
    composer.root.hidden = false
    errEl.hidden = !errorText
    errEl.textContent = errorText ?? ''
    brandFootEl.hidden = Boolean(branding.hidePoweredBy)
    brandFootEl.textContent = strings.poweredBy
    composer.update({
      pendingAttachments,
      replyTo: replyToMessage
        ? {
            id: replyToMessage.id,
            author: replyToMessage.actorName ?? strings.message,
            excerpt:
              replyToMessage.bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 96) ||
              (replyToMessage.attachments[0]?.filename ?? strings.attachment)
          }
        : null,
      isSending,
      isUploading,
      hasSession: Boolean(sessionToken),
      voiceEnabled: settings.voiceNotes !== false,
      locale: activeLocale(),
      strings
    })
  }

  const syncCsat = () => {
    if (!csatUrl) {
      cleanupCsat?.()
      cleanupCsat = undefined
      activeCsatUrl = null
      return
    }
    if (activeCsatUrl === csatUrl) return
    activeCsatUrl = csatUrl
    const targetUrl = csatUrl
    void loadWidgetChunk<{
      mountCsatCard: (
        c: HTMLElement,
        sr: ShadowRoot,
        o: { apiUrl: string; csatUrl: string; strings: Partial<WidgetStrings> }
      ) => () => void
    }>(ctx.moduleBaseUrl, 'extras.js').then((mod) => {
      if (activeCsatUrl === targetUrl) {
        cleanupCsat?.()
        cleanupCsat = mod.mountCsatCard(csatHost, ctx.shadowRoot, {
          apiUrl,
          csatUrl: targetUrl,
          strings
        })
      }
    })
  }

  const renderBody = () => {
    if (hasArticles()) {
      bodyEl.setAttribute('role', 'tabpanel')
      bodyEl.setAttribute('id', `sbz-panel-${activeTab}`)
      bodyEl.setAttribute('aria-labelledby', `sbz-tab-${activeTab}`)
    } else {
      bodyEl.removeAttribute('role')
      bodyEl.removeAttribute('id')
      bodyEl.removeAttribute('aria-labelledby')
    }

    if (activeTab === 'articles' && hasArticles()) {
      ensureHelpLoaded()
      bodyEl.replaceChildren(helpHost)
      return
    }

    const nodes: HTMLElement[] = []
    const liveIds = new Set(messages.map((m) => m.id))
    for (const [id, entry] of renderedMsgs) {
      if (!liveIds.has(id)) {
        entry.destroy()
        renderedMsgs.delete(id)
      }
    }

    if (messages.length === 0) {
      if (branding.prechat?.enabled) nodes.push(prechatHost)
      const prompts = settings.quickPrompts ?? strings.quickPrompts
      const firstName = settings.name?.trim().split(' ')[0]
      nodes.push(
        el(
          'div',
          { class: 'sbz-welcome' },
          el('p', {
            class: 'sbz-welcome-title',
            text:
              settings.greeting ??
              (firstName
                ? strings.greeting.replace('Hi there!', `Hi ${firstName}!`)
                : strings.greeting)
          }),
          el('p', { class: 'sbz-welcome-sub', text: settings.subtitle ?? strings.subtitle }),
          prompts.length > 0
            ? el(
                'div',
                { class: 'sbz-prompts' },
                ...prompts.map((prompt) =>
                  el('button', {
                    type: 'button',
                    class: 'sbz-prompt-chip',
                    text: prompt,
                    disabled: !sessionToken || isSending,
                    on: { click: () => void sendPayload(prompt, []) }
                  })
                )
              )
            : null
        )
      )
    } else {
      const buildMessageItem = messageItemFactory
      if (!buildMessageItem) {
        void ensureMessageItem()
      } else {
        let lastDay = ''
        messages.forEach((msg, idx) => {
          const dayKey = new Date(msg.createdAt).toDateString()
          const showDay = dayKey !== lastDay
          lastDay = dayKey
          if (showDay) {
            nodes.push(
              el(
                'div',
                { class: 'sbz-day' },
                el('span', { text: formatDayLabel(msg.createdAt, strings) })
              )
            )
          }

          const prev = idx > 0 ? messages[idx - 1] : null
          const isGrouped =
            !showDay &&
            Boolean(prev) &&
            prev?.actorType === msg.actorType &&
            new Date(msg.createdAt).getTime() - new Date(prev?.createdAt ?? 0).getTime() < 120_000

          let cached = renderedMsgs.get(msg.id)
          if (!cached || cached.isGrouped !== isGrouped) {
            cached?.destroy()
            const item = buildMessageItem({
              message: msg,
              apiUrl,
              sessionToken,
              shadowRoot: ctx.shadowRoot,
              moduleBaseUrl: ctx.moduleBaseUrl,
              isGrouped,
              strings,
              resolveMessage: (id) => messages.find((item) => item.id === id),
              onReply: (message) => {
                replyToMessage = message
                renderFoot()
              },
              onInteractiveAction: (value) => {
                if (value.trim()) void sendPayload(value.trim(), [])
              },
              onInteractiveFormSubmit: (formId, values) => {
                void sendPayload('', [], { formId, values })
              }
            })
            cached = { ...item, dayKey, isGrouped }
            renderedMsgs.set(msg.id, cached)
          }
          nodes.push(cached.root)
        })
      }
      if (branding.prechat?.enabled) nodes.push(followUpHost)
    }

    if (branding.prechat?.enabled) {
      void loadWidgetChunk<{
        syncPrechatSlots: (o: {
          settings: SubizaWidgetSettings
          config?: typeof branding.prechat
          supportOnline: boolean
          hasMessages: boolean
          shadowRoot: ShadowRoot
          prechatHost: HTMLElement
          followUpHost: HTMLElement
          strings?: Partial<WidgetStrings>
          onUpdateSettings: (next: SubizaWidgetSettings) => void
          onRerender: () => void
        }) => void
      }>(ctx.moduleBaseUrl, 'prechat.js').then((mod) => {
        mod.syncPrechatSlots({
          settings,
          config: branding.prechat,
          supportOnline,
          hasMessages: messages.length > 0,
          shadowRoot: ctx.shadowRoot,
          prechatHost,
          followUpHost,
          strings,
          onUpdateSettings: (next) => {
            settings = next
            void initSession(settings)
            renderBody()
          },
          onRerender: renderBody
        })
      })
    }

    typingBubble.hidden = !isSupportTyping
    ;(typingBubble.lastChild as HTMLElement).textContent = strings.typing
    jumpBtn.textContent = `↓ ${strings.newMessages}`
    nodes.push(typingBubble, csatHost, jumpBtn)

    const nearBottom = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 120
    bodyEl.replaceChildren(...nodes)
    syncCsat()
    if (isOpen) {
      if (nearBottom || messages.length <= 1) {
        bodyEl.scrollTop = bodyEl.scrollHeight
        jumpBtn.hidden = true
      } else {
        jumpBtn.hidden = false
      }
    }
    sendReadReceipt()
  }

  const renderPanel = () => {
    panel.hidden = !isOpen
    panel.classList.toggle('sbz-expanded', isExpanded)
    panel.setAttribute('dir', isRtlLocale(activeLocale()) ? 'rtl' : 'ltr')
    panel.setAttribute('aria-label', branding.workspaceName)
    launcher?.classList.toggle('sbz-open', isOpen)
    if (launcher instanceof HTMLElement) {
      // The visible label names the closed launcher; once it collapses to the
      // close glyph, an explicit localized label keeps it accessible.
      const labelText = (ctx.shadowRoot.querySelector('.sbz-label')?.textContent ?? '').trim()
      launcher.setAttribute(
        'aria-label',
        isOpen ? strings.close : labelText || strings.openChat || 'Open support chat'
      )
    }
    if (isOpen) setUnread(0)
    else header.closeMenu()
    renderHeader()
    renderTabs()
    renderBody()
    renderFoot()
  }

  const syncLocale = async (loc: string) => {
    strings = await loadLocaleStrings(loc, ctx.moduleBaseUrl)
    renderPanel()
  }

  const resyncMessages = async () => {
    if (!conversationId) {
      await initSession(settings)
      return
    }
    const targetConvId = conversationId
    try {
      const data = await withTokenRetry((tok) =>
        apiJson<{ messages: WidgetMessage[]; lastSeq: number }>(
          `${apiUrl}/api/v1/widget/conversations/${encodeURIComponent(targetConvId)}/messages`,
          {
            headers: { Authorization: `Bearer ${tok}` }
          }
        )
      )
      messages = data.messages
      lastSeq = Math.max(lastSeq, data.lastSeq)
      renderBody()
      renderHeader()
    } catch {
      // Non-fatal; next WS sync or reconnect will retry
    }
  }

  const connectWs = () => {
    ws?.close()
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
    if (pingTimer !== null) {
      window.clearInterval(pingTimer)
      pingTimer = null
    }
    if (!sessionToken || disposed) return
    let attempt = 0

    const openSocket = () => {
      if (!sessionToken || disposed) return
      const socket = new WebSocket(
        `${toWsBase(apiUrl)}/ws/widget?token=${encodeURIComponent(sessionToken)}`
      )
      ws = socket

      socket.addEventListener('open', () => {
        if (ws !== socket) {
          socket.close()
          return
        }
        attempt = 0
        wsConnected = true
        renderHeader()
        socket.send(JSON.stringify({ type: 'sync', lastSeq }))
        pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }))
          }
        }, 25_000)
      })

      socket.addEventListener('message', (evt) => {
        if (ws !== socket) return
        try {
          const data = JSON.parse(String(evt.data)) as {
            type: string
            conversationId?: string
            online?: boolean
            message?: WidgetMessage
            events?: WidgetMessage[]
            lastSeq?: number
            typers?: Array<{ actorType: string }>
            seqNum?: number
            readerType?: 'agent' | 'contact'
            readAt?: string
          }

          if (data.type === 'timeline.event.created' && data.message) {
            const incoming = data.message
            if (conversationId && incoming.conversationId !== conversationId) return
            lastSeq = Math.max(lastSeq, incoming.seqNum)
            if (!conversationId) conversationId = incoming.conversationId
            if (!messages.some((m) => m.id === incoming.id)) {
              messages = [...messages, incoming]
            }
            if (incoming.actorType !== 'contact') {
              clearSupportTyping()
              if (!isMuted) {
                void loadWidgetChunk<{ playChime: () => void }>(
                  ctx.moduleBaseUrl,
                  'extras.js'
                ).then((m) => m.playChime())
              }
              if (!isOpen) setUnread(unreadCount + 1)
              else if (activeTab !== 'chat') {
                chatTabUnread = true
                renderTabs()
              }
            }
            renderBody()
            renderHeader()
          } else if (data.type === 'sync.batch' && Array.isArray(data.events)) {
            if (typeof data.lastSeq === 'number') lastSeq = Math.max(lastSeq, data.lastSeq)
            const scoped = conversationId
              ? data.events.filter((item) => item.conversationId === conversationId)
              : data.events
            if (scoped.length > 0) {
              const seen = new Set(messages.map((m) => m.id))
              const next = [...messages]
              for (const item of scoped) {
                if (!seen.has(item.id)) next.push(item)
              }
              messages = next.sort((a, b) => a.seqNum - b.seqNum)
              renderBody()
              renderHeader()
            }
          } else if (data.type === 'sync.required') {
            void resyncMessages()
          } else if (data.type === 'message.read' && data.readerType === 'agent') {
            if (data.conversationId && conversationId && data.conversationId !== conversationId)
              return
            const seq = typeof data.seqNum === 'number' ? data.seqNum : 0
            messages = messages.map((message) =>
              message.actorType === 'contact' && message.seqNum <= seq
                ? {
                    ...message,
                    deliveryStatus: 'read',
                    readAt: data.readAt ?? new Date().toISOString()
                  }
                : message
            )
            for (const id of renderedMsgs.keys()) renderedMsgs.delete(id)
            renderBody()
          } else if (data.type === 'presence.support') {
            supportOnline = Boolean(data.online)
            if (!supportOnline && isSupportTyping) {
              clearSupportTyping()
              renderBody()
            }
            renderHeader()
          } else if (data.type === 'presence.typing') {
            if (data.conversationId && conversationId && data.conversationId !== conversationId) {
              return
            }
            const nextTyping = (data.typers ?? []).some((t) => t.actorType === 'agent')
            clearSupportTyping()
            isSupportTyping = nextTyping
            if (nextTyping) {
              supportTypingTimer = window.setTimeout(() => {
                supportTypingTimer = null
                isSupportTyping = false
                renderBody()
              }, 7000)
            }
            renderBody()
          }
        } catch {
          // Ignore malformed WS frames
        }
      })

      socket.addEventListener('close', (evt) => {
        if (ws !== socket) return
        if (pingTimer !== null) {
          window.clearInterval(pingTimer)
          pingTimer = null
        }
        clearSupportTyping()
        wsConnected = false
        ws = null
        renderHeader()
        renderBody()
        if (evt.code === 1008) {
          void initSession(settings)
          return
        }
        const delay = Math.min(15_000, 500 * 2 ** attempt) + Math.floor(Math.random() * 400)
        attempt += 1
        reconnectTimer = window.setTimeout(openSocket, delay)
      })
    }

    openSocket()
  }

  const startProactive = () => {
    poller?.stop()
    poller = undefined
    for (const timer of proactiveTimers) window.clearTimeout(timer)
    proactiveTimers.clear()
    if (!sessionToken || disposed) return
    const tok = sessionToken
    const id = window.setTimeout(() => {
      proactiveTimers.delete(id)
      if (disposed) return
      void loadWidgetChunk<{
        startProactivePoller: (o: {
          apiUrl: string
          sessionToken: string
          workspaceId: string
          attributes: Record<string, unknown>
          initialEvents: string[]
          shadowRoot: ShadowRoot
          isOpen: () => boolean
          closeLabel: () => string
          supportLabel: () => string
          getConversationId: () => string | null
          onOpen: () => void
          onTrigger: (m: WidgetMessage) => void
        }) => { stop: () => void; track: (ev: string) => void; clearTeaser: () => void }
      }>(ctx.moduleBaseUrl, 'extras.js').then((mod) => {
        if (disposed) return
        poller = mod.startProactivePoller({
          apiUrl,
          sessionToken: tok,
          workspaceId: settings.workspaceId,
          attributes: settings.attributes ?? {},
          initialEvents: trackedEvents,
          shadowRoot: ctx.shadowRoot,
          isOpen: () => isOpen,
          closeLabel: () => strings.close,
          supportLabel: () => strings.support ?? 'Support',
          getConversationId: () => conversationId,
          onOpen: () => {
            chatTabUnread = false
            ctx.setOpen(true)
          },
          onTrigger: (msg) => {
            if (!messages.some((m) => m.id === msg.id)) messages = [...messages, msg]
            activeTab = 'chat'
            if (isOpen) {
              chatTabUnread = false
              renderPanel()
            }
          }
        })
      })
    }, 1500)
    proactiveTimers.add(id)
  }

  const initSession = (active: SubizaWidgetSettings): Promise<void> =>
    (pendingInit = (async () => {
      try {
        errorText = null
        let storedAnon: string | undefined
        try {
          storedAnon = localStorage.getItem(anonKey) ?? undefined
        } catch {}
        const data = await apiJson<InitResponse>(`${apiUrl}/api/v1/widget/init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: active.workspaceId,
            anonymousToken: storedAnon,
            userId: active.userId,
            userHash: active.userHash,
            name: active.name,
            email: active.email,
            phone: active.phone,
            locale: active.locale,
            attributes: active.attributes
          })
        })
        if (disposed) return
        try {
          localStorage.setItem(anonKey, data.anonymousToken)
        } catch {}
        sessionToken = data.sessionToken
        conversationId = data.conversationId
        csatUrl = data.csatUrl ?? null
        supportOnline = Boolean(data.supportOnline)
        clearSupportTyping()
        branding = data.branding
        hasServerBranding = true
        if (!hasArticles()) activeTab = 'chat'
        messages = data.messages
        lastSeq = data.lastSeq
        if (data.contact) {
          settings.name ||= data.contact.name ?? undefined
          settings.email ||= data.contact.email ?? undefined
          settings.phone ||= data.contact.phone ?? undefined
        }

        // Seed the launcher badge from persisted read state so a returning
        // visitor sees replies that arrived since their last visit — before any
        // realtime event fires.
        if (!isOpen) setUnread(countUnreadSupport(data.messages))

        ctx.applyBrand(active.brandColor ?? data.branding.brandColor)
        syncWrap()
        if (wrapEl) {
          if (isRtlLocale(active.locale ?? data.branding.defaultLocale)) {
            wrapEl.setAttribute('dir', 'rtl')
          } else {
            wrapEl.removeAttribute('dir')
          }
        }
        await Promise.all([
          syncLocale(activeLocale()),
          data.messages.length > 0 && !messageItemFactory ? ensureMessageItem() : Promise.resolve()
        ])
        if (disposed) return
        connectWs()
        startProactive()
      } catch (err) {
        if (disposed) return
        errorText = err instanceof Error ? err.message : strings.connectFailed
        renderFoot()
      }
    })())

  ctx.onOpenChange((nextOpen) => {
    isOpen = nextOpen
    if (nextOpen) poller?.clearTeaser()
    renderPanel()
  })

  ctx.onTrack((ev) => {
    trackedEvents.push(ev)
    poller?.track(ev)
  })

  ctx.onIdentify((payload: SubizaIdentifyPayload) => {
    settings = {
      ...ctx.settings,
      userId: payload.userId,
      userHash: payload.userHash,
      name: payload.name || ctx.settings.name,
      email: payload.email || ctx.settings.email,
      attributes: payload.attributes ?? ctx.settings.attributes
    }
    void initSession(settings)
  })

  // Browsers suspend AudioContext until the first user gesture. Warm the
  // shared context on the first interaction anywhere on the host page so the
  // new-message chime is audible even when the panel was never opened.
  const primeAudio = () => {
    void loadWidgetChunk<{ unlockAudio?: () => void }>(ctx.moduleBaseUrl, 'extras.js').then((m) =>
      m.unlockAudio?.()
    )
  }
  window.addEventListener('pointerdown', primeAudio, { once: true, capture: true })
  window.addEventListener('keydown', primeAudio, { once: true, capture: true })

  const destroy = () => {
    if (disposed) return
    disposed = true

    window.visualViewport?.removeEventListener('resize', syncWrap)
    window.removeEventListener('pointerdown', primeAudio, true)
    window.removeEventListener('keydown', primeAudio, true)

    // Null the websocket before close so its close handler cannot schedule a
    // reconnect into a widget instance whose DOM is already being removed.
    const socket = ws
    ws = null
    socket?.close()
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
    if (typingTimer !== null) window.clearTimeout(typingTimer)
    for (const timer of proactiveTimers) window.clearTimeout(timer)
    if (pingTimer !== null) window.clearInterval(pingTimer)
    reconnectTimer = null
    typingTimer = null
    proactiveTimers.clear()
    pingTimer = null
    clearSupportTyping()
    poller?.stop()
    cleanupCsat?.()
    header.destroy()
    composer.destroy()
    for (const entry of renderedMsgs.values()) entry.destroy()
    renderedMsgs.clear()

    unreadCount = 0
    syncTitleBadge()
  }

  renderPanel()
  void initSession(settings)

  return { updateSettings, destroy }
}
