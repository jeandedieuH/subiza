import { el, iconSvg } from '../lib/dom'
import { loadWidgetChunk } from '../lib/helpers'
import type { AttachmentItem, WidgetStrings } from '../types'

const MIC_PATHS = [
  'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z',
  'M19 10v2a7 7 0 0 1-14 0v-2',
  'M12 19v3'
]

const SMILE_PATHS = [
  'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20Z',
  'M8 14s1.5 2 4 2 4-2 4-2',
  'M9 9h.01',
  'M15 9h.01'
]

export interface ComposerState {
  pendingAttachments: AttachmentItem[]
  replyTo: { id: string; author: string; excerpt: string } | null
  isSending: boolean
  isUploading: boolean
  hasSession: boolean
  voiceEnabled: boolean
  locale: string
  strings: WidgetStrings
}

export function createComposer(opts: {
  initialDraft: string
  shadowRoot: ShadowRoot
  moduleBaseUrl: string
  onDraftChange: (next: string) => void
  onUploadFile: (file: File) => Promise<AttachmentItem | null>
  onRemoveAttachment: (id: string) => void
  onClearReply?: (() => void) | undefined
  onSend: (extraAttachmentIds?: string[]) => Promise<void>
  onError: (msg: string) => void
}) {
  let draft = opts.initialDraft
  let showFormat = false
  let previewMode = false
  let showEmoji = false
  let recording = false
  let state: ComposerState | null = null
  let cleanupFmt: (() => void) | undefined
  let cleanupEmoji: (() => void) | undefined
  let cleanupRec: (() => void) | undefined

  const quoteEl = el('div', { class: 'sbz-quote-bar', hidden: true })
  const chipsEl = el('div', { class: 'sbz-chips', hidden: true })
  const emojiHost = el('div')
  const fmtHost = el('div')
  const recHost = el('div', { class: 'sbz-composer', hidden: true })
  const previewBox = el('div', { class: 'sbz-preview-box sbz-md', hidden: true })

  const fileInput = el('input', {
    type: 'file',
    hidden: true,
    on: {
      change: () => {
        const file = fileInput.files?.[0]
        if (file) void opts.onUploadFile(file)
        fileInput.value = ''
      }
    }
  })

  const textarea = el('textarea', {
    class: 'sbz-input',
    attrs: { rows: '1' },
    on: {
      input: () => {
        setDraft(textarea.value)
        opts.onDraftChange(textarea.value)
      },
      paste: (e) => {
        const items = (e as ClipboardEvent).clipboardData?.items
        if (!items) return
        for (let i = 0; i < items.length; i += 1) {
          const file = items[i]?.getAsFile()
          if (file?.type.startsWith('image/')) {
            e.preventDefault()
            void opts.onUploadFile(file)
            break
          }
        }
      },
      keydown: (e) => {
        const ke = e as KeyboardEvent
        if ((ke.metaKey || ke.ctrlKey) && !ke.shiftKey) {
          const k = ke.key.toLowerCase()
          if (k === 'b' || k === 'i' || k === 'e' || k === 'k') {
            ke.preventDefault()
            void loadWidgetChunk<{
              applyMarkdownShortcut: (
                k: string,
                t: HTMLTextAreaElement,
                d: (v: string) => void
              ) => boolean
            }>(opts.moduleBaseUrl, 'extras.js').then((m) =>
              m.applyMarkdownShortcut(k, textarea, (v) => {
                setDraft(v)
                opts.onDraftChange(v)
              })
            )
            return
          }
        }
        if (ke.key === 'Enter' && !ke.shiftKey) {
          ke.preventDefault()
          closeEmoji()
          if (!sendBtn.disabled) void opts.onSend()
        }
      }
    }
  })
  textarea.value = draft

  const attachBtn = el('button', {
    type: 'button',
    class: 'sbz-icon-btn',
    text: '+',
    on: { click: () => fileInput.click() }
  })

  const fmtBtn = el('button', {
    type: 'button',
    class: 'sbz-icon-btn',
    text: 'Aa',
    on: { click: () => toggleFormat() }
  })

  const emojiBtn = el(
    'button',
    {
      type: 'button',
      class: 'sbz-icon-btn',
      attrs: { 'aria-expanded': 'false' },
      on: { click: () => toggleEmoji() }
    },
    iconSvg(SMILE_PATHS, 15)
  )

  const micBtn = el(
    'button',
    {
      type: 'button',
      class: 'sbz-icon-btn',
      on: { click: () => startRecording() }
    },
    iconSvg(MIC_PATHS, 15)
  )

  const sendBtn = el('button', { type: 'submit', class: 'sbz-btn' })

  const form = el(
    'form',
    {
      class: 'sbz-form',
      on: {
        submit: (e) => {
          e.preventDefault()
          closeEmoji()
          if (!sendBtn.disabled) void opts.onSend()
        }
      }
    },
    fileInput,
    attachBtn,
    fmtBtn,
    textarea,
    previewBox,
    emojiBtn,
    micBtn,
    sendBtn
  )

  const normalWrap = el(
    'div',
    { class: 'sbz-composer' },
    quoteEl,
    chipsEl,
    emojiHost,
    fmtHost,
    form
  )
  const root = el('div', {}, normalWrap, recHost)

  const syncHeightsAndButtons = () => {
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(110, Math.max(38, textarea.scrollHeight))}px`
    if (!state) return
    sendBtn.disabled =
      state.isSending ||
      state.isUploading ||
      !state.hasSession ||
      (!draft.trim() && state.pendingAttachments.length === 0)
  }

  const renderPreview = () => {
    textarea.hidden = previewMode
    previewBox.hidden = !previewMode
    if (!previewMode) return
    if (!draft.trim()) {
      previewBox.replaceChildren()
      return
    }
    void loadWidgetChunk<{
      renderMarkdownInto: (c: HTMLElement, sr: ShadowRoot, src: string) => void
    }>(opts.moduleBaseUrl, 'markdown.js').then((mod) => {
      if (previewMode) mod.renderMarkdownInto(previewBox, opts.shadowRoot, draft)
    })
  }

  const toggleFormat = () => {
    showFormat = !showFormat
    fmtBtn.classList.toggle('sbz-icon-on', showFormat)
    if (!showFormat) {
      cleanupFmt?.()
      cleanupFmt = undefined
      previewMode = false
      renderPreview()
      return
    }
    if (!state) return
    const curState = state
    void loadWidgetChunk<{
      mountFormatToolbar: (
        c: HTMLElement,
        sr: ShadowRoot,
        o: {
          getTextarea: () => HTMLTextAreaElement | null
          getDraft: () => string
          onDraft: (v: string) => void
          onTogglePreview: () => boolean
          locale: string
          strings: Partial<WidgetStrings>
          onError: (m: string) => void
        }
      ) => () => void
    }>(opts.moduleBaseUrl, 'extras.js').then((mod) => {
      if (!showFormat) return
      cleanupFmt?.()
      cleanupFmt = mod.mountFormatToolbar(fmtHost, opts.shadowRoot, {
        getTextarea: () => textarea,
        getDraft: () => draft,
        onDraft: (v) => {
          setDraft(v)
          opts.onDraftChange(v)
        },
        onTogglePreview: () => {
          previewMode = !previewMode
          renderPreview()
          return previewMode
        },
        locale: curState.locale,
        strings: curState.strings,
        onError: opts.onError
      })
    })
  }

  const closeEmoji = () => {
    if (!showEmoji && !cleanupEmoji) return
    showEmoji = false
    emojiBtn.classList.remove('sbz-icon-on')
    emojiBtn.setAttribute('aria-expanded', 'false')
    cleanupEmoji?.()
    cleanupEmoji = undefined
  }

  const toggleEmoji = () => {
    if (showEmoji) {
      closeEmoji()
      return
    }
    showEmoji = true
    emojiBtn.classList.add('sbz-icon-on')
    emojiBtn.setAttribute('aria-expanded', 'true')
    const label = state?.strings.emoji ?? 'Emoji'
    void loadWidgetChunk<{
      mountEmojiPopover: (
        c: HTMLElement,
        sr: ShadowRoot,
        l: string,
        p: (em: string) => void,
        o?: { onClose?: () => void; triggerEl?: HTMLElement }
      ) => () => void
    }>(opts.moduleBaseUrl, 'extras.js').then((mod) => {
      if (!showEmoji) return
      cleanupEmoji?.()
      cleanupEmoji = mod.mountEmojiPopover(
        emojiHost,
        opts.shadowRoot,
        label,
        (em) => {
          const start = textarea.selectionStart ?? draft.length
          const end = textarea.selectionEnd ?? draft.length
          const next = `${draft.slice(0, start)}${em}${draft.slice(end)}`
          const caret = start + em.length
          setDraft(next)
          opts.onDraftChange(next)
          closeEmoji()
          requestAnimationFrame(() => {
            textarea.focus()
            textarea.setSelectionRange(caret, caret)
          })
        },
        { onClose: closeEmoji, triggerEl: emojiBtn }
      )
    })
  }

  const setRecordingMode = (active: boolean) => {
    recording = active
    normalWrap.hidden = active
    recHost.hidden = !active
  }

  const startRecording = () => {
    if (recording || !state) return
    closeEmoji()
    const curStrings = state.strings
    setRecordingMode(true)
    void loadWidgetChunk<{
      mountVoiceRecorderBar: (
        c: HTMLElement,
        sr: ShadowRoot,
        o: {
          strings: WidgetStrings
          onSendFile: (f: File) => Promise<void>
          onCancel: () => void
          onError: (m: string) => void
        }
      ) => () => void
    }>(opts.moduleBaseUrl, 'voice.js').then((mod) => {
      if (!recording) return
      cleanupRec?.()
      cleanupRec = mod.mountVoiceRecorderBar(recHost, opts.shadowRoot, {
        strings: curStrings,
        onSendFile: async (file) => {
          const uploaded = await opts.onUploadFile(file)
          if (uploaded) await opts.onSend([uploaded.id])
          setRecordingMode(false)
        },
        onCancel: () => setRecordingMode(false),
        onError: opts.onError
      })
    })
  }

  const setDraft = (next: string) => {
    draft = next
    if (textarea.value !== next) textarea.value = next
    syncHeightsAndButtons()
    if (previewMode) renderPreview()
  }

  const update = (next: ComposerState) => {
    state = next
    textarea.placeholder = next.strings.placeholder
    attachBtn.setAttribute('aria-label', next.strings.attach)
    attachBtn.disabled = !next.hasSession || next.isUploading
    fmtBtn.setAttribute('aria-label', next.strings.formatting)
    emojiBtn.setAttribute('aria-label', next.strings.emoji)
    micBtn.hidden = !next.voiceEnabled
    micBtn.disabled = !next.hasSession
    micBtn.setAttribute('aria-label', next.strings.voiceNote)
    sendBtn.textContent = next.strings.send

    quoteEl.hidden = !next.replyTo
    quoteEl.replaceChildren(
      ...(next.replyTo
        ? [
            el(
              'div',
              { class: 'sbz-quote-bar-copy' },
              el('strong', { text: next.replyTo.author }),
              el('span', { text: next.replyTo.excerpt })
            ),
            el('button', {
              type: 'button',
              class: 'sbz-quote-clear',
              text: '×',
              ariaLabel: next.strings.cancelReply ?? 'Cancel reply',
              on: { click: () => opts.onClearReply?.() }
            })
          ]
        : [])
    )

    chipsEl.hidden = next.pendingAttachments.length === 0
    chipsEl.replaceChildren(
      ...next.pendingAttachments.map((att) =>
        el(
          'span',
          { class: 'sbz-chip' },
          el('span', { class: 'sbz-chip-name', text: att.filename }),
          el('button', {
            type: 'button',
            text: '×',
            on: { click: () => opts.onRemoveAttachment(att.id) }
          })
        )
      )
    )
    syncHeightsAndButtons()
  }

  const destroy = () => {
    cleanupFmt?.()
    cleanupEmoji?.()
    cleanupRec?.()
  }

  return { root, update, setDraft, destroy }
}
