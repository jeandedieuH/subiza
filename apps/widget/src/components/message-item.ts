import { el, iconSvg } from '../lib/dom'
import {
  formatFileSize,
  formatTime,
  hasMarkdownSyntax,
  loadWidgetChunk,
  resolveWidgetAttachmentUrl
} from '../lib/helpers'
import type { WidgetMessage, WidgetStrings } from '../types'

const CLIP_PATH =
  'M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6a4 4 0 1 1 5.7 5.7l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5'

export function createMessageItem(opts: {
  message: WidgetMessage
  apiUrl: string
  sessionToken: string | null
  shadowRoot: ShadowRoot
  moduleBaseUrl: string
  isGrouped: boolean
  strings: WidgetStrings
  resolveMessage?: (id: string) => WidgetMessage | undefined
  onReply?: ((message: WidgetMessage) => void) | undefined
  onInteractiveAction?: ((value: string) => void) | undefined
  onInteractiveFormSubmit?: ((formId: string, values: Record<string, string>) => void) | undefined
}): { root: HTMLElement; destroy: () => void } {
  const { message: msg, apiUrl, sessionToken, shadowRoot, moduleBaseUrl, isGrouped, strings } = opts
  const isContact = msg.actorType === 'contact'
  const isAi = msg.actorType === 'ai_agent'
  const author =
    msg.actorName ??
    (isContact ? (strings.you ?? 'You') : isAi ? 'Subiza AI' : (strings.support ?? 'Support'))
  const hasBody = msg.bodyMarkdown.trim().length > 0
  const cleanups: Array<() => void> = []
  let disposed = false

  const bubble = el('div', {
    class: `sbz-msg ${isContact ? 'sbz-msg-contact' : 'sbz-msg-agent'}`
  })

  const quoted = msg.replyToEventId ? opts.resolveMessage?.(msg.replyToEventId) : undefined
  if (msg.replyToEventId) {
    bubble.appendChild(
      el(
        'div',
        { class: 'sbz-quote' },
        el('strong', { text: quoted?.actorName ?? strings.message ?? 'Message' }),
        el('span', {
          text:
            quoted?.bodyMarkdown.replace(/\s+/g, ' ').trim().slice(0, 120) ||
            (quoted?.attachments[0]?.filename ??
              strings.originalUnavailable ??
              'Original message unavailable')
        })
      )
    )
  }

  if (hasBody) {
    const isRich = hasMarkdownSyntax(msg.bodyMarkdown)
    const bodyEl = el('div', { class: isRich ? 'sbz-md' : '', text: msg.bodyMarkdown })
    bubble.appendChild(bodyEl)
    if (isRich) {
      void loadWidgetChunk<{
        renderMarkdownInto: (c: HTMLElement, sr: ShadowRoot, src: string) => void
      }>(moduleBaseUrl, 'markdown.js').then((mod) => {
        if (!disposed) mod.renderMarkdownInto(bodyEl, shadowRoot, msg.bodyMarkdown)
      })
    }
  }

  if (msg.interactivePayload && opts.onInteractiveAction) {
    const host = el('div')
    bubble.appendChild(host)
    void loadWidgetChunk<{
      renderInteractivePayload: (o: {
        payload: Record<string, unknown>
        onAction: (value: string) => void
        onFormSubmit?: (formId: string, values: Record<string, string>) => void
        shadowRoot?: ShadowRoot | undefined
        strings?: Partial<WidgetStrings>
      }) => HTMLElement | null
    }>(moduleBaseUrl, 'interactive.js').then((mod) => {
      if (!disposed) {
        const rendered = mod.renderInteractivePayload({
          payload: msg.interactivePayload ?? {},
          onAction: opts.onInteractiveAction ?? (() => undefined),
          onFormSubmit: opts.onInteractiveFormSubmit ?? (() => undefined),
          shadowRoot,
          strings
        })
        if (rendered) host.replaceChildren(rendered)
      }
    })
  }

  for (const att of msg.attachments) {
    const inlineUrl = resolveWidgetAttachmentUrl(apiUrl, att, sessionToken, false)
    const downloadUrl = resolveWidgetAttachmentUrl(apiUrl, att, sessionToken, true)

    if (att.mimeType.startsWith('audio/')) {
      const audioHost = el('div', { class: 'sbz-att-block' })
      bubble.appendChild(audioHost)
      void loadWidgetChunk<{
        mountAudioPlayer: (
          c: HTMLElement,
          sr: ShadowRoot,
          o: { src: string; seed: string; strings?: Partial<WidgetStrings> }
        ) => () => void
      }>(moduleBaseUrl, 'voice.js').then((mod) => {
        if (!disposed) {
          cleanups.push(
            mod.mountAudioPlayer(audioHost, shadowRoot, {
              src: inlineUrl,
              seed: att.id,
              strings
            })
          )
        }
      })
    } else if (att.mimeType.startsWith('image/')) {
      const img = el('img', {
        class: 'sbz-img',
        attrs: { src: inlineUrl, alt: att.filename, loading: 'lazy' }
      })
      const btn = el(
        'button',
        {
          type: 'button',
          class: 'sbz-img-btn',
          on: {
            click: () => {
              void loadWidgetChunk<{
                openLightbox: (sr: ShadowRoot, s: string, a: string, c: string) => void
              }>(moduleBaseUrl, 'extras.js').then((mod) =>
                mod.openLightbox(shadowRoot, inlineUrl, att.filename, strings.close)
              )
            }
          }
        },
        img
      )
      bubble.appendChild(btn)
    } else {
      const link = el(
        'a',
        {
          class: 'sbz-att',
          attrs: { href: downloadUrl, target: '_blank', rel: 'noopener noreferrer' }
        },
        iconSvg(CLIP_PATH, 13),
        el('span', { class: 'sbz-att-name', text: att.filename }),
        el('span', { class: 'sbz-att-size', text: formatFileSize(att.sizeBytes) })
      )
      bubble.appendChild(link)
    }
  }

  let copyBtn: HTMLButtonElement | null = null
  if (hasBody) {
    const btn = el('button', {
      type: 'button',
      class: 'sbz-copy-btn',
      ariaLabel: strings.copy ?? 'Copy',
      text: '⧉',
      on: {
        click: () => {
          void navigator.clipboard?.writeText(msg.bodyMarkdown)
          btn.textContent = '✓'
          window.setTimeout(() => {
            btn.textContent = '⧉'
          }, 1400)
        }
      }
    })
    copyBtn = btn
  }

  const statusText = !isContact
    ? null
    : msg.deliveryStatus === 'read' || msg.readAt
      ? (strings.statusRead ?? 'Read')
      : msg.deliveryStatus === 'delivered' || msg.deliveredAt
        ? (strings.statusDelivered ?? 'Delivered')
        : msg.deliveryStatus === 'failed'
          ? (strings.statusFailed ?? 'Failed')
          : msg.deliveryStatus === 'sent'
            ? (strings.statusSent ?? 'Sent')
            : null

  const replyBtn = opts.onReply
    ? el('button', {
        type: 'button',
        class: 'sbz-copy-btn',
        ariaLabel: strings.reply ?? 'Reply',
        text: '↩',
        on: { click: () => opts.onReply?.(msg) }
      })
    : null

  bubble.appendChild(
    el(
      'div',
      { class: 'sbz-msg-foot' },
      el('span', { class: 'sbz-meta', text: formatTime(msg.createdAt) }),
      statusText
        ? el('span', {
            class: `sbz-status sbz-status-${msg.deliveryStatus ?? 'sent'}`,
            text: statusText
          })
        : null,
      replyBtn,
      copyBtn
    )
  )

  const row = el(
    'div',
    {
      class: `sbz-msg-row ${isContact ? 'sbz-row-contact' : 'sbz-row-agent'} ${isGrouped ? 'sbz-grouped' : ''}`
    },
    !isGrouped && !isContact
      ? el(
          'div',
          { class: 'sbz-msg-author' },
          el('span', { text: author }),
          isAi ? el('span', { class: 'sbz-ai-pill', text: strings.aiBadge ?? 'AI' }) : null
        )
      : null,
    bubble
  )

  return {
    root: row,
    destroy: () => {
      disposed = true
      for (const fn of cleanups) fn()
    }
  }
}
