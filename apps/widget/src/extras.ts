import type { HeaderState } from './components/header'
import { createMessageItem as createBaseMessageItem } from './components/message-item'
import { el, iconSvg } from './lib/dom'
import { appendSheet } from './lib/sheet'
import type { WidgetMessage, WidgetStrings } from './types'

export const EMOJI_LIST = [
  '😀',
  '😊',
  '😂',
  '🥰',
  '😎',
  '🤔',
  '😅',
  '🙏',
  '👍',
  '👎',
  '👏',
  '🙌',
  '🔥',
  '✨',
  '🎉',
  '❤️',
  '💯',
  '✅',
  '❌',
  '⚠️',
  '💡',
  '🚀',
  '⚡',
  '💬',
  '📎',
  '🎙️',
  '📸',
  '💳',
  '📦',
  '🛠️',
  '🐛',
  '🔒'
]

export const EXTRAS_CSS = `
.sbz-msg-row{display:flex;flex-direction:column;max-width:86%}
.sbz-row-contact{align-self:flex-end;align-items:flex-end}
.sbz-row-agent{align-self:flex-start;align-items:flex-start}
.sbz-grouped{margin-top:-4px}
.sbz-msg-author{display:flex;align-items:center;font-size:11px;font-weight:600;color:var(--sbz-text-muted);margin:0 4px 3px;gap:5px}
.sbz-ai-pill{font-size:10px;font-weight:700;padding:1px 6px;border-radius:var(--sbz-radius-pill);background:var(--sbz-brand-subtle);color:var(--sbz-brand-text)}
.sbz-msg{position:relative;padding:9px 12px;border-radius:var(--sbz-radius-xl);word-break:break-word;font-size:13.5px;max-width:100%;white-space:pre-wrap}
.sbz-msg-contact{background:var(--sbz-brand);color:var(--sbz-brand-fg);border-end-end-radius:var(--sbz-radius-sm)}
.sbz-msg-agent{background:var(--sbz-canvas);color:var(--sbz-text);border:1px solid var(--sbz-border);border-end-start-radius:var(--sbz-radius-sm)}
.sbz-msg-foot{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:4px}
.sbz-meta{font-size:10.5px;opacity:.72}
.sbz-copy-btn{border:none;background:none;color:inherit;opacity:0;cursor:pointer;padding:0 2px;font-size:11px}
.sbz-msg:hover .sbz-copy-btn,.sbz-copy-btn:focus-visible{opacity:.85}
.sbz-att-block{margin-top:6px}
.sbz-att{display:inline-flex;align-items:center;gap:6px;margin-top:6px;padding:5px 9px;border-radius:var(--sbz-radius-md);font-size:12px;background:var(--sbz-muted-wash);color:inherit;text-decoration:none;max-width:100%}
.sbz-msg-contact .sbz-att{background:color-mix(in srgb,var(--sbz-brand-fg) 20%,#0000)}
.sbz-att-name{max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sbz-att-size{font-size:10.5px;opacity:.75;flex-shrink:0}
.sbz-img-btn{display:block;border:none;background:none;padding:0;margin-top:6px;cursor:zoom-in;border-radius:var(--sbz-radius-md);overflow:hidden}
.sbz-img{display:block;max-width:220px;max-height:180px;object-fit:cover;border-radius:var(--sbz-radius-md)}
.sbz-emoji-pop{position:absolute;bottom:calc(100% + 8px);inset-inline-end:0;width:min(296px,100%);max-width:100%;box-sizing:border-box;background:var(--sbz-canvas);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);padding:8px;display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px;box-shadow:var(--sbz-overlay-shadow);z-index:10;overflow:hidden}
.sbz-emoji-btn{border:none;background:none;width:100%;min-width:0;height:32px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:17px;line-height:1;border-radius:6px;cursor:pointer;transition:background-color .12s,transform .12s}
.sbz-emoji-btn:hover{background:var(--sbz-muted-wash);transform:scale(1.1)}
.sbz-emoji-btn:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:-1px}
.sbz-fmt-bar{display:flex;align-items:center;gap:3px;padding:4px 0 6px;flex-wrap:wrap}
.sbz-fmt-btn{border:1px solid var(--sbz-border);background:var(--sbz-surface);color:var(--sbz-text);border-radius:var(--sbz-radius-sm);height:24px;min-width:26px;padding:0 6px;font-size:11.5px;cursor:pointer}
.sbz-fmt-on{border-color:var(--sbz-brand-text);background:var(--sbz-brand-subtle);color:var(--sbz-brand-text)}
.sbz-fmt-prev{margin-inline-start:auto}
.sbz-preview-box{flex:1;min-width:0;border:1px solid var(--sbz-input-border);border-radius:var(--sbz-radius-xl);padding:8px 10px;font:inherit;font-size:13.5px;max-height:110px;min-height:38px;color:var(--sbz-text);background:var(--sbz-canvas);overflow-y:auto}
.sbz-csat{background:var(--sbz-canvas);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);padding:10px 12px;margin-top:4px;text-align:center}
.sbz-csat-done{font-size:12.5px;font-weight:600;color:#10b981}
.sbz-csat-title{margin:0 0 6px;font-size:12.5px;font-weight:600}
.sbz-stars{display:flex;justify-content:center;gap:4px}
.sbz-star{border:none;background:none;font-size:20px;color:var(--sbz-text-faint);cursor:pointer;padding:0 2px;transition:transform .12s,color .12s}
.sbz-star:hover,.sbz-star-on{color:#f59e0b;transform:scale(1.12)}
.sbz-csat-row{display:flex;gap:6px;margin-top:8px}
.sbz-csat-input{flex:1;border:1px solid var(--sbz-input-border);border-radius:var(--sbz-radius-md);padding:5px 8px;font:inherit;font-size:12px;background:var(--sbz-canvas);color:var(--sbz-text)}
.sbz-csat-btn{border:none;border-radius:var(--sbz-radius-md);padding:5px 10px;background:var(--sbz-brand);color:var(--sbz-brand-fg);font-size:12px;font-weight:600;cursor:pointer}
.sbz-lightbox{position:fixed;inset:0;background:rgb(0 0 0 / .82);z-index:2147483001;display:flex;align-items:center;justify-content:center;padding:20px}
.sbz-lightbox img{max-width:92vw;max-height:88vh;border-radius:var(--sbz-radius-lg);box-shadow:0 20px 60px rgb(0 0 0 / .5)}
.sbz-lightbox-x{position:absolute;top:16px;inset-inline-end:16px;width:36px;height:36px;border-radius:50%;border:none;background:rgb(255 255 255 / .18);color:#fff;font-size:20px;cursor:pointer}
@keyframes sbz-menupop{from{opacity:0;transform:translateY(-4px) scale(.96)}to{opacity:1;transform:translateY(0) scale(1)}}
.sbz-menu{position:absolute;top:calc(100% + 6px);inset-inline-end:12px;min-width:196px;padding:5px;background:var(--sbz-canvas);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);box-shadow:0 12px 32px -4px rgb(0 0 0/16%),0 2px 6px rgb(0 0 0/6%);z-index:30;display:flex;flex-direction:column;gap:2px;transform-origin:top right;animation:sbz-menupop .15s var(--sbz-ease-out)}
[dir=rtl] .sbz-menu{transform-origin:top left}
.sbz-wrap.sbz-dark .sbz-menu{box-shadow:0 16px 40px -4px rgb(0 0 0/56%),0 2px 8px rgb(0 0 0/30%)}
.sbz-menu-item{appearance:none;border:0;background:transparent;color:var(--sbz-text);font:inherit;font-size:13px;font-weight:500;padding:8px 10px;border-radius:var(--sbz-radius-lg);display:flex;align-items:center;gap:9px;width:100%;text-align:start;cursor:pointer;transition:background-color 140ms ease,transform 140ms var(--sbz-ease-out)}
.sbz-menu-item svg{color:var(--sbz-icon);flex-shrink:0}
@media (hover:hover) and (pointer:fine){.sbz-menu-item:hover{background:var(--sbz-muted-wash)}.sbz-menu-item:hover svg{color:var(--sbz-text)}}
.sbz-menu-item:active{transform:scale(.98)}
.sbz-menu-item:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:-2px}
.sbz-menu-sep{height:1px;background:var(--sbz-border);margin:4px 6px}
.sbz-proactive{position:fixed;bottom:84px;inset-inline-end:20px;z-index:2147482999;max-width:min(312px,calc(100vw - 40px));display:flex;align-items:flex-start;gap:8px;padding:12px 14px;background:var(--sbz-canvas);color:var(--sbz-text);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-xl);box-shadow:var(--sbz-overlay-shadow);cursor:pointer;text-align:start;transform-origin:bottom right;animation:sbz-menupop .2s var(--sbz-ease-out);transition:transform 160ms var(--sbz-ease-out),border-color 140ms ease}
.sbz-wrap.sbz-left .sbz-proactive{inset-inline-end:auto;inset-inline-start:20px;transform-origin:bottom left}
[dir=rtl] .sbz-proactive{transform-origin:bottom left}
[dir=rtl] .sbz-wrap.sbz-left .sbz-proactive{transform-origin:bottom right}
@media (hover:hover) and (pointer:fine){.sbz-proactive:hover{border-color:var(--sbz-brand);transform:translateY(-1px)}}
.sbz-proactive:active{transform:scale(.98)}
.sbz-proactive-body{flex:1;min-width:0;font-size:13.5px;line-height:1.45;word-break:break-word;white-space:pre-wrap}
.sbz-proactive-dot{width:8px;height:8px;border-radius:999px;background:var(--sbz-brand);margin-top:5px;flex-shrink:0}
.sbz-proactive-close{appearance:none;border:0;background:transparent;color:var(--sbz-text-muted);width:22px;height:22px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;font-size:15px;line-height:1;transition:background-color 140ms ease,color 140ms ease}
.sbz-proactive-close:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-proactive-close:focus-visible,.sbz-proactive:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.sbz-menu,.sbz-proactive{animation:none!important}.sbz-menu-item,.sbz-proactive,.sbz-proactive-close{transition:none!important}}
`

export function wrapSelection(
  text: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder: string
): { value: string; nextStart: number; nextEnd: number } {
  const selected = text.slice(start, end)
  const inner = selected || placeholder
  const value = `${text.slice(0, start)}${before}${inner}${after}${text.slice(end)}`
  const nextStart = start + before.length
  const nextEnd = nextStart + inner.length
  return { value, nextStart, nextEnd }
}

export function prefixLines(
  text: string,
  start: number,
  end: number,
  prefix: string
): { value: string; nextStart: number; nextEnd: number } {
  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  const lineEndIdx = text.indexOf('\n', end)
  const blockEnd = lineEndIdx === -1 ? text.length : lineEndIdx
  const slice = text.slice(lineStart, blockEnd)
  const updated = slice
    .split('\n')
    .map((line) => (line.startsWith(prefix) ? line : `${prefix}${line}`))
    .join('\n')
  const value = `${text.slice(0, lineStart)}${updated}${text.slice(blockEnd)}`
  return { value, nextStart: lineStart, nextEnd: lineStart + updated.length }
}

export function applyMarkdownShortcut(
  key: string,
  el: HTMLTextAreaElement,
  onDraft: (v: string) => void
): boolean {
  const map: Record<string, [string, string, string]> = {
    b: ['**', '**', 'bold'],
    i: ['*', '*', 'italic'],
    e: ['`', '`', 'code'],
    k: ['[', '](https://)', 'link']
  }
  const spec = map[key.toLowerCase()]
  if (!spec) return false
  const start = el.selectionStart ?? el.value.length
  const end = el.selectionEnd ?? el.value.length
  const res = wrapSelection(el.value, start, end, spec[0], spec[1], spec[2])
  onDraft(res.value)
  requestAnimationFrame(() => {
    el.focus()
    el.setSelectionRange(res.nextStart, res.nextEnd)
  })
  return true
}

// One shared AudioContext: creating it inside a user-gesture listener (see
// unlockAudio) satisfies autoplay policies, so later realtime chimes are
// audible even when they fire outside any gesture.
let sharedAudioCtx: AudioContext | null = null
let lastChimeAt = 0

function ensureAudioContext(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new Ctor()
    return sharedAudioCtx
  } catch {
    return null
  }
}

/** Warms/resumes the shared AudioContext; call from a user-gesture listener. */
export function unlockAudio(): void {
  const ctx = ensureAudioContext()
  if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
}

export function playChime(): void {
  try {
    // Throttle back-to-back realtime events into a single audible cue.
    const nowMs = Date.now()
    if (nowMs - lastChimeAt < 1500) return
    lastChimeAt = nowMs

    const ctx = ensureAudioContext()
    if (!ctx) return
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const now = ctx.currentTime
    ;[587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.001, now + idx * 0.08)
      gain.gain.exponentialRampToValueAtTime(0.05, now + idx * 0.08 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.08)
      osc.stop(now + idx * 0.08 + 0.24)
    })
  } catch {
    // Ignore AudioContext restrictions
  }
}

export function mountFormatToolbar(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  opts: {
    getTextarea: () => HTMLTextAreaElement | null
    getDraft: () => string
    onDraft: (v: string) => void
    onTogglePreview: () => boolean
    locale: string
    strings: Partial<WidgetStrings>
    onError: (m: string) => void
  }
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')
  const bar = document.createElement('div')
  bar.className = 'sbz-fmt-bar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', opts.strings.formatting ?? 'Formatting')

  const apply = (before: string, after: string, ph: string, linePrefix?: string) => {
    const el = opts.getTextarea()
    const text = opts.getDraft()
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const res = linePrefix
      ? prefixLines(text, start, end, linePrefix)
      : wrapSelection(text, start, end, before, after, ph)
    opts.onDraft(res.value)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(res.nextStart, res.nextEnd)
    })
  }

  const mkBtn = (label: string, title: string, onClick: () => void, cls = 'sbz-fmt-btn') => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = cls
    b.title = title
    b.textContent = label
    b.addEventListener('click', onClick)
    return b
  }

  const bBtn = mkBtn('B', opts.strings.bold ?? 'Bold (Ctrl+B)', () => apply('**', '**', 'bold'))
  bBtn.style.fontWeight = '700'
  const iBtn = mkBtn('I', opts.strings.italic ?? 'Italic (Ctrl+I)', () => apply('*', '*', 'italic'))
  iBtn.style.fontStyle = 'italic'
  const cBtn = mkBtn('</>', opts.strings.code ?? 'Code (Ctrl+E)', () => apply('`', '`', 'code'))
  const lBtn = mkBtn('🔗', opts.strings.link ?? 'Link (Ctrl+K)', () =>
    apply('[', '](https://)', 'link')
  )
  const ulBtn = mkBtn('•≡', opts.strings.list ?? 'List', () => apply('', '', 'item', '- '))

  bar.append(bBtn, iBtn, cBtn, lBtn, ulBtn)

  let dictation: { stop: () => void } | null = null
  if (isSpeechDictationSupported()) {
    const dBtn = mkBtn(
      '🗣',
      opts.strings.dictate ?? 'Voice to text',
      () => {
        if (dictation) {
          dictation.stop()
          dictation = null
          dBtn.classList.remove('sbz-fmt-on')
          return
        }
        dBtn.classList.add('sbz-fmt-on')
        dictation = startSpeechDictation({
          locale: opts.locale,
          strings: opts.strings,
          onResult: (t) => {
            const cur = opts.getDraft()
            opts.onDraft(cur ? `${cur.trimEnd()} ${t}` : t)
          },
          onEnd: () => {
            dictation = null
            dBtn.classList.remove('sbz-fmt-on')
          },
          onError: (m) => {
            dictation = null
            dBtn.classList.remove('sbz-fmt-on')
            opts.onError(m)
          }
        })
      },
      'sbz-fmt-btn'
    )
    bar.appendChild(dBtn)
  }

  const prevBtn = mkBtn(
    opts.strings.preview ?? 'Preview',
    opts.strings.preview ?? 'Preview',
    () => {
      const nextPreview = opts.onTogglePreview()
      prevBtn.classList.toggle('sbz-fmt-on', nextPreview)
      prevBtn.textContent = nextPreview
        ? (opts.strings.edit ?? 'Edit')
        : (opts.strings.preview ?? 'Preview')
    },
    'sbz-fmt-btn sbz-fmt-prev'
  )
  bar.appendChild(prevBtn)

  container.replaceChildren(bar)
  return () => {
    dictation?.stop()
    container.replaceChildren()
  }
}

export function mountEmojiPopover(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  label: string,
  onPick: (emoji: string) => void,
  opts?: { onClose?: () => void; triggerEl?: HTMLElement }
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')
  const pop = document.createElement('div')
  pop.className = 'sbz-emoji-pop'
  pop.setAttribute('role', 'listbox')
  pop.setAttribute('aria-label', label)
  for (const em of EMOJI_LIST) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'sbz-emoji-btn'
    btn.textContent = em
    btn.addEventListener('click', () => onPick(em))
    pop.appendChild(btn)
  }
  const onPointerDown = (e: PointerEvent) => {
    const path = e.composedPath()
    if (!path.includes(pop) && (!opts?.triggerEl || !path.includes(opts.triggerEl))) {
      opts?.onClose?.()
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') opts?.onClose?.()
  }
  document.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKeyDown)
  container.replaceChildren(pop)
  return () => {
    document.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('keydown', onKeyDown)
    container.replaceChildren()
  }
}

export function mountCsatCard(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  opts: { apiUrl: string; csatUrl: string; strings: Partial<WidgetStrings> }
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')
  let token: string | null = null
  try {
    token = new URL(opts.csatUrl).searchParams.get('token')
  } catch {
    token = null
  }
  if (!token) return () => undefined

  const rateTitle = opts.strings.rateTitle ?? 'How was your support experience?'
  let score = 0
  const form = document.createElement('form')
  form.className = 'sbz-csat'

  const title = document.createElement('p')
  title.className = 'sbz-csat-title'
  title.textContent = rateTitle

  const starsWrap = document.createElement('div')
  starsWrap.className = 'sbz-stars'
  starsWrap.setAttribute('role', 'radiogroup')
  starsWrap.setAttribute('aria-label', rateTitle)

  const row = document.createElement('div')
  row.className = 'sbz-csat-row'
  row.hidden = true

  const input = document.createElement('input')
  input.type = 'text'
  input.className = 'sbz-csat-input'
  input.placeholder = opts.strings.ratePlaceholder ?? 'Optional comment...'

  const btn = document.createElement('button')
  btn.type = 'submit'
  btn.className = 'sbz-csat-btn'
  btn.textContent = opts.strings.submit ?? 'Submit'
  row.append(input, btn)

  const starBtns = [1, 2, 3, 4, 5].map((n) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'sbz-star'
    b.setAttribute(
      'aria-label',
      (opts.strings.ratingStarLabel ?? '{n} of 5').replace('{n}', String(n))
    )
    b.textContent = '★'
    b.addEventListener('click', () => {
      score = n
      row.hidden = false
      for (let idx = 0; idx < starBtns.length; idx += 1) {
        starBtns[idx]?.classList.toggle('sbz-star-on', idx < score)
      }
    })
    starsWrap.appendChild(b)
    return b
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (!score || !token) return
    btn.disabled = true
    void fetch(`${opts.apiUrl}/api/v1/csat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        score,
        ...(input.value.trim() ? { comment: input.value.trim() } : {})
      })
    })
      .then((res) => {
        if (res.ok) {
          form.className = 'sbz-csat sbz-csat-done'
          form.replaceChildren(
            document.createTextNode(
              `✓ ${opts.strings.rateThanks ?? 'Thank you for your feedback!'}`
            )
          )
        }
      })
      .finally(() => {
        btn.disabled = false
      })
  })

  form.append(title, starsWrap, row)
  container.replaceChildren(form)
  return () => container.replaceChildren()
}

export function openLightbox(
  shadowRoot: ShadowRoot,
  src: string,
  alt: string,
  closeLabel: string
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')
  const overlay = document.createElement('div')
  overlay.className = 'sbz-lightbox'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'sbz-lightbox-x'
  closeBtn.setAttribute('aria-label', closeLabel)
  closeBtn.textContent = '×'

  const img = document.createElement('img')
  img.src = src
  img.alt = alt
  img.addEventListener('click', (e) => e.stopPropagation())

  const close = () => {
    overlay.remove()
    window.removeEventListener('keydown', onKey)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }

  overlay.addEventListener('click', close)
  closeBtn.addEventListener('click', close)
  window.addEventListener('keydown', onKey)

  overlay.append(closeBtn, img)
  shadowRoot.appendChild(overlay)
  return close
}

export function exportTranscriptMarkdown(workspaceName: string, messages: WidgetMessage[]): void {
  const lines: string[] = [`# ${workspaceName} — Support Transcript`, '']
  for (const msg of messages) {
    const who = msg.actorName ?? (msg.actorType === 'contact' ? 'You' : 'Support')
    const time = new Date(msg.createdAt).toLocaleString()
    lines.push(`### ${who} (${time})`)
    if (msg.bodyMarkdown.trim()) lines.push(msg.bodyMarkdown.trim())
    for (const att of msg.attachments) {
      lines.push(`- Attachment: ${att.filename} (${att.mimeType})`)
    }
    lines.push('')
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `support-transcript-${new Date().toISOString().slice(0, 10)}.md`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface SpeechRecognitionInstance {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult:
    | ((ev: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>
      }) => void)
    | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function getSpeechCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

export function isSpeechDictationSupported(): boolean {
  return getSpeechCtor() !== null
}

export function startSpeechDictation({
  locale,
  strings,
  onResult,
  onEnd,
  onError
}: {
  locale: string
  strings?: Partial<WidgetStrings>
  onResult: (transcript: string) => void
  onEnd: () => void
  onError: (msg: string) => void
}): { stop: () => void } {
  const Ctor = getSpeechCtor()
  if (!Ctor) {
    onError(strings?.dictationUnavailable ?? 'Speech dictation unavailable')
    return { stop: () => undefined }
  }
  const rec = new Ctor()
  rec.continuous = true
  rec.interimResults = false
  rec.lang = locale || 'en-US'
  rec.onresult = (ev) => {
    let text = ''
    for (let i = 0; i < ev.results.length; i += 1) {
      const item = ev.results[i]
      if (item?.[0]?.transcript) {
        text += `${item[0].transcript} `
      }
    }
    if (text.trim()) onResult(text.trim())
  }
  rec.onerror = (ev) => onError(ev.error || (strings?.dictationError ?? 'Dictation error'))
  rec.onend = onEnd
  rec.start()
  return {
    stop: () => {
      try {
        rec.stop()
      } catch {
        // Ignore already stopped
      }
    }
  }
}

export interface ProactiveTriggerMatch {
  id: string
  messageMarkdown: string
  delaySeconds: number
  oncePerContact: boolean
}

export interface ProactivePollerHandle {
  stop: () => void
  track: (eventName: string) => void
  clearTeaser: () => void
}

function readSeenTriggers(storageKey: string, legacyKey: string): Set<string> {
  const seen = new Set<string>()
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) seen.add(item)
        }
      }
    }
    const legacy = localStorage.getItem(legacyKey)
    if (legacy) seen.add(legacy)
  } catch {
    // Storage unavailable (private mode).
  }
  return seen
}

function writeSeenTriggers(storageKey: string, seen: Set<string>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...seen].slice(-100)))
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function startProactivePoller(opts: {
  apiUrl: string
  sessionToken: string
  workspaceId: string
  attributes: Record<string, unknown>
  initialEvents?: string[]
  shadowRoot?: ShadowRoot
  isOpen?: () => boolean
  closeLabel?: () => string
  supportLabel?: () => string
  getConversationId?: () => string | null
  onOpen?: () => void
  onTrigger: (message: WidgetMessage) => void
}): ProactivePollerHandle {
  let pageUrl = location.href
  let pageStarted = Date.now()
  let stopped = false
  let inFlight = false
  const storageKey = `subiza_proactive_seen_${opts.workspaceId}`
  const legacyKey = `subiza_proactive_${opts.workspaceId}`
  const persistedSeen = readSeenTriggers(storageKey, legacyKey)
  const firedThisPage = new Set<string>()
  const events: string[] = []
  const delayTimers = new Set<number>()
  let cleanupTeaser: (() => void) | undefined

  const recordEvent = (raw: string) => {
    const name = raw.trim().slice(0, 80)
    if (!name || events.includes(name)) return
    if (events.length >= 30) events.shift()
    events.push(name)
  }
  for (const ev of opts.initialEvents ?? []) recordEvent(ev)

  const clearTeaser = () => {
    cleanupTeaser?.()
    cleanupTeaser = undefined
  }

  const evaluate = async () => {
    if (stopped || inFlight || document.hidden) return
    // Reset dwell timer and per-page dedupe when an SPA navigates to a new URL.
    if (location.href !== pageUrl) {
      pageUrl = location.href
      pageStarted = Date.now()
      firedThisPage.clear()
    }
    inFlight = true
    try {
      const seenTriggerIds = [...new Set([...persistedSeen, ...firedThisPage])]
      const res = await fetch(`${opts.apiUrl}/api/v1/widget/proactive/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.sessionToken}`
        },
        body: JSON.stringify({
          pageUrl,
          pageTitle: document.title.slice(0, 200),
          timeOnPageSeconds: Math.floor((Date.now() - pageStarted) / 1000),
          events,
          attributes: opts.attributes,
          seenTriggerIds
        })
      })
      if (!res.ok || stopped) return
      const data = (await res.json()) as { trigger: ProactiveTriggerMatch | null }
      const match = data.trigger
      if (!match || stopped) return
      if (firedThisPage.has(match.id)) return
      if (match.oncePerContact && persistedSeen.has(match.id)) return

      firedThisPage.add(match.id)
      if (match.oncePerContact) {
        persistedSeen.add(match.id)
        writeSeenTriggers(storageKey, persistedSeen)
      }

      const deliver = () => {
        if (stopped) return
        opts.onTrigger({
          id: `proactive-${match.id}`,
          conversationId: opts.getConversationId?.() ?? '',
          seqNum: -1,
          actorType: 'system',
          actorName: opts.supportLabel?.() ?? 'Support',
          eventType: 'message',
          bodyMarkdown: match.messageMarkdown,
          attachments: [],
          createdAt: new Date().toISOString()
        })
        if (opts.shadowRoot && !opts.isOpen?.()) {
          clearTeaser()
          cleanupTeaser = mountProactiveTeaser(opts.shadowRoot, {
            message: match.messageMarkdown,
            closeLabel: opts.closeLabel?.() ?? 'Close',
            onOpen: () => {
              cleanupTeaser = undefined
              opts.onOpen?.()
            },
            onDismiss: () => {
              cleanupTeaser = undefined
            }
          })
        }
      }

      if (match.delaySeconds > 0) {
        const id = window.setTimeout(() => {
          delayTimers.delete(id)
          deliver()
        }, match.delaySeconds * 1000)
        delayTimers.add(id)
      } else {
        deliver()
      }
    } catch {
      // Non-fatal network error; next interval retries cleanly.
    } finally {
      inFlight = false
    }
  }

  const timer = window.setInterval(() => {
    void evaluate()
  }, 5000)
  // Run an initial check right away so zero-dwell triggers fire promptly.
  void evaluate()

  return {
    stop: () => {
      stopped = true
      window.clearInterval(timer)
      for (const id of delayTimers) window.clearTimeout(id)
      delayTimers.clear()
      clearTeaser()
    },
    track: (eventName: string) => {
      recordEvent(eventName)
      void evaluate()
    },
    clearTeaser
  }
}

/**
 * Renders a dismissible proactive greeting bubble above the widget launcher so
 * proactive triggers invite engagement without forcibly covering the page.
 */
export function mountProactiveTeaser(
  shadowRoot: ShadowRoot,
  opts: {
    message: string
    closeLabel: string
    onOpen: () => void
    onDismiss: () => void
  }
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')
  const wrap = shadowRoot.querySelector('.sbz-wrap') ?? shadowRoot
  const bubble = el('div', {
    class: 'sbz-proactive',
    attrs: { role: 'button', tabindex: '0', 'aria-live': 'polite' }
  })
  const dot = el('span', { class: 'sbz-proactive-dot', attrs: { 'aria-hidden': 'true' } })
  const body = el('div', { class: 'sbz-proactive-body', text: opts.message })
  const closeBtn = el('button', {
    type: 'button',
    class: 'sbz-proactive-close',
    text: '×',
    attrs: { 'aria-label': opts.closeLabel },
    on: {
      click: (e: Event) => {
        e.stopPropagation()
        bubble.remove()
        opts.onDismiss()
      }
    }
  })

  const activate = () => {
    bubble.remove()
    opts.onOpen()
  }
  bubble.addEventListener('click', activate)
  bubble.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate()
    } else if (e.key === 'Escape') {
      bubble.remove()
      opts.onDismiss()
    }
  })

  bubble.append(dot, body, closeBtn)
  wrap.appendChild(bubble)
  return () => bubble.remove()
}

const HEADER_MENU_ICONS = {
  export: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
  volOn: ['M11 5L6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7'],
  volOff: ['M11 5L6 9H2v6h4l5 4V5z', 'M22 9l-6 6', 'M16 9l6 6'],
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  sun: [
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4'
  ],
  expand: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
  compact: [
    'M8 3v3a2 2 0 0 1-2 2H3',
    'M21 8h-3a2 2 0 0 1-2-2V3',
    'M16 21v-3a2 2 0 0 1 2-2h3',
    'M3 16h3a2 2 0 0 1 2 2v3'
  ]
}

export function mountHeaderMenu(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  state: HeaderState,
  handlers: {
    onToggleMute: () => void
    onToggleTheme: () => void
    onToggleExpand: () => void
    onExport: () => void
  },
  triggerEl: HTMLElement,
  onClose: () => void
): () => void {
  appendSheet(shadowRoot, EXTRAS_CSS, 'extras')

  const menu = el('div', {
    class: 'sbz-menu',
    attrs: { role: 'menu', 'aria-label': state.strings.moreOptions }
  })

  const items: HTMLButtonElement[] = []
  const addItem = (
    icon: string | string[],
    label: string,
    onAction: () => void,
    extraClass?: string
  ) => {
    const btn = el(
      'button',
      {
        type: 'button',
        class: extraClass ? `sbz-menu-item ${extraClass}` : 'sbz-menu-item',
        attrs: { role: 'menuitem', tabindex: '-1' },
        on: {
          click: () => {
            onAction()
            onClose()
          }
        }
      },
      iconSvg(icon, 15),
      el('span', { text: label })
    )
    items.push(btn)
    menu.appendChild(btn)
  }

  addItem(
    state.isMuted ? HEADER_MENU_ICONS.volOn : HEADER_MENU_ICONS.volOff,
    state.isMuted ? state.strings.unmute : state.strings.mute,
    handlers.onToggleMute
  )
  addItem(
    state.isDark ? HEADER_MENU_ICONS.sun : HEADER_MENU_ICONS.moon,
    state.isDark ? state.strings.lightMode : state.strings.darkMode,
    handlers.onToggleTheme
  )
  addItem(
    state.isExpanded ? HEADER_MENU_ICONS.compact : HEADER_MENU_ICONS.expand,
    state.isExpanded ? state.strings.compact : state.strings.expand,
    handlers.onToggleExpand,
    'sbz-hide-sm'
  )

  if (state.canExport) {
    menu.appendChild(el('div', { class: 'sbz-menu-sep', attrs: { role: 'separator' } }))
    addItem(HEADER_MENU_ICONS.export, state.strings.exportChat, handlers.onExport)
  }

  const getVisibleItems = () => items.filter((item) => item.offsetParent !== null)

  const onPointerDown = (e: PointerEvent) => {
    const path = e.composedPath()
    if (!path.includes(menu) && !path.includes(triggerEl)) {
      onClose()
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      triggerEl.focus()
      return
    }
    const visible = getVisibleItems()
    if (visible.length === 0) return
    const active = shadowRoot.activeElement as HTMLElement | null
    const idx = visible.indexOf(active as HTMLButtonElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      visible[(idx + 1) % visible.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      visible[(idx - 1 + visible.length) % visible.length]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      visible[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      visible[visible.length - 1]?.focus()
    }
  }

  document.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKeyDown)
  container.replaceChildren(menu)
  const rafId = requestAnimationFrame(() => {
    getVisibleItems()[0]?.focus()
  })

  return () => {
    cancelAnimationFrame(rafId)
    document.removeEventListener('pointerdown', onPointerDown)
    window.removeEventListener('keydown', onKeyDown)
    container.replaceChildren()
  }
}

export function createMessageItem(opts: Parameters<typeof createBaseMessageItem>[0]) {
  appendSheet(opts.shadowRoot, EXTRAS_CSS, 'extras')
  return createBaseMessageItem(opts)
}
