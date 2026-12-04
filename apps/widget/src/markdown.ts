import { appendSheet } from './lib/sheet'

const SAFE_URL_RE = /^(https?:\/\/|mailto:)/i

export function isSafeUrl(url: string): boolean {
  return SAFE_URL_RE.test(url.trim())
}

export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'strike'; children: InlineToken[] }
  | { type: 'link'; label: string; href: string }

export type BlockToken =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: 1 | 2 | 3; children: InlineToken[] }
  | { type: 'quote'; lines: InlineToken[][] }
  | { type: 'list'; ordered: boolean; items: InlineToken[][] }
  | { type: 'paragraph'; lines: InlineToken[][] }

const INLINE_SRC =
  '(`[^`\\n]+`|\\*\\*[^*\\n]+\\*\\*|__[^_\\n]+__|~~[^~\\n]+~~|\\*[^*\\n]+\\*|_[^_\\n]+_|\\[[^\\]\\n]+\\]\\([^)\\s]+\\)|https?:\\/\\/[^\\s<]+[^\\s<.,;:!?)"\'])'

export function parseInline(text: string): InlineToken[] {
  const out: InlineToken[] = []
  const re = new RegExp(INLINE_SRC, 'g')
  let last = 0
  let match: RegExpExecArray | null = re.exec(text)

  while (match !== null) {
    if (match.index > last) out.push({ type: 'text', text: text.slice(last, match.index) })
    const tok = match[0]

    if (tok.startsWith('`') && tok.endsWith('`')) {
      out.push({ type: 'code', text: tok.slice(1, -1) })
    } else if (
      (tok.startsWith('**') && tok.endsWith('**')) ||
      (tok.startsWith('__') && tok.endsWith('__'))
    ) {
      out.push({ type: 'bold', children: parseInline(tok.slice(2, -2)) })
    } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
      out.push({ type: 'strike', children: parseInline(tok.slice(2, -2)) })
    } else if (
      (tok.startsWith('*') && tok.endsWith('*')) ||
      (tok.startsWith('_') && tok.endsWith('_'))
    ) {
      out.push({ type: 'italic', children: parseInline(tok.slice(1, -1)) })
    } else if (tok.startsWith('[')) {
      const split = tok.indexOf('](')
      const label = tok.slice(1, split)
      const href = tok.slice(split + 2, -1)
      if (isSafeUrl(href)) out.push({ type: 'link', label, href })
      else out.push({ type: 'text', text: tok })
    } else if (isSafeUrl(tok)) {
      out.push({ type: 'link', label: tok, href: tok })
    } else {
      out.push({ type: 'text', text: tok })
    }

    last = match.index + tok.length
    match = re.exec(text)
  }

  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

export function parseMarkdown(source: string): BlockToken[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: BlockToken[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''

    const fence = /^```([\w-]*)\s*$/.exec(line)
    if (fence) {
      const lang = fence[1] ?? ''
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !(lines[i] ?? '').startsWith('```')) {
        codeLines.push(lines[i] ?? '')
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') })
      continue
    }

    if (!line.trim()) {
      i += 1
      continue
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      const len = (heading[1]?.length ?? 1) as 1 | 2 | 3
      blocks.push({ type: 'heading', level: len, children: parseInline(heading[2] ?? '') })
      i += 1
      continue
    }

    if (line.startsWith('>')) {
      const qLines: InlineToken[][] = []
      while (i < lines.length && (lines[i] ?? '').startsWith('>')) {
        qLines.push(parseInline((lines[i] ?? '').replace(/^>\s?/, '')))
        i += 1
      }
      blocks.push({ type: 'quote', lines: qLines })
      continue
    }

    if (/^[-*]\s+/.test(line)) {
      const items: InlineToken[][] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? '')) {
        items.push(parseInline((lines[i] ?? '').replace(/^[-*]\s+/, '')))
        i += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: InlineToken[][] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? '')) {
        items.push(parseInline((lines[i] ?? '').replace(/^\d+\.\s+/, '')))
        i += 1
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }

    const pLines: InlineToken[][] = []
    while (i < lines.length) {
      const cur = lines[i] ?? ''
      if (
        !cur.trim() ||
        cur.startsWith('```') ||
        cur.startsWith('>') ||
        /^(#{1,3}|[-*]|\d+\.)\s+/.test(cur)
      ) {
        break
      }
      pLines.push(parseInline(cur))
      i += 1
    }
    blocks.push({ type: 'paragraph', lines: pLines })
  }

  return blocks
}

const MD_CSS = `
.sbz-md p,.sbz-md-p{margin:0}.sbz-md p+p,.sbz-md-p+.sbz-md-p{margin-top:6px}
.sbz-md-h{margin:2px 0 4px;font-size:13.5px;font-weight:700}
.sbz-md-quote{margin:4px 0;padding-inline-start:8px;border-inline-start:3px solid currentColor;opacity:.88}
.sbz-md-list{margin:4px 0;padding-inline-start:18px}
.sbz-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;padding:1px 5px;border-radius:4px;background:var(--sbz-muted-wash)}
.sbz-msg-contact .sbz-code{background:color-mix(in srgb,var(--sbz-brand-fg) 18%,transparent)}
.sbz-code-wrap{margin:6px 0;border-radius:var(--sbz-radius-md);overflow:hidden;border:1px solid var(--sbz-border);background:#0f172a;color:#e2e8f0}
.sbz-code-head{display:flex;justify-content:space-between;align-items:center;padding:4px 8px;font-size:10.5px;background:#1e293b;color:#94a3b8}
.sbz-code-copy{border:none;background:none;color:inherit;cursor:pointer;font-size:10.5px}
.sbz-pre{margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.4}
.sbz-link{color:inherit;text-decoration:underline;text-underline-offset:2px;font-weight:500}
`

function appendInlineDom(parent: HTMLElement, tokens: InlineToken[]): void {
  for (const tok of tokens) {
    if (tok.type === 'text') {
      parent.appendChild(document.createTextNode(tok.text))
    } else if (tok.type === 'code') {
      const code = document.createElement('code')
      code.className = 'sbz-code'
      code.textContent = tok.text
      parent.appendChild(code)
    } else if (tok.type === 'bold') {
      const el = document.createElement('strong')
      appendInlineDom(el, tok.children)
      parent.appendChild(el)
    } else if (tok.type === 'italic') {
      const el = document.createElement('em')
      appendInlineDom(el, tok.children)
      parent.appendChild(el)
    } else if (tok.type === 'strike') {
      const el = document.createElement('del')
      appendInlineDom(el, tok.children)
      parent.appendChild(el)
    } else if (tok.type === 'link') {
      const a = document.createElement('a')
      a.className = 'sbz-link'
      a.href = tok.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.textContent = tok.label
      parent.appendChild(a)
    }
  }
}

function appendLineGroup(parent: HTMLElement, lines: InlineToken[][]): void {
  lines.forEach((line, idx) => {
    if (idx > 0) parent.appendChild(document.createElement('br'))
    appendInlineDom(parent, line)
  })
}

/** Renders parsed Markdown into safe DOM nodes (never uses innerHTML). */
export function renderMarkdownInto(
  container: HTMLElement,
  shadowRoot: ShadowRoot,
  source: string
): void {
  appendSheet(shadowRoot, MD_CSS, 'md')
  const blocks = parseMarkdown(source)
  const frag = document.createDocumentFragment()

  for (const b of blocks) {
    if (b.type === 'code') {
      const wrap = document.createElement('div')
      wrap.className = 'sbz-code-wrap'
      const head = document.createElement('div')
      head.className = 'sbz-code-head'
      const langSpan = document.createElement('span')
      langSpan.textContent = b.lang || 'code'
      const copyBtn = document.createElement('button')
      copyBtn.type = 'button'
      copyBtn.className = 'sbz-code-copy'
      copyBtn.textContent = 'Copy'
      copyBtn.addEventListener('click', () => {
        void navigator.clipboard?.writeText(b.code)
        copyBtn.textContent = '✓'
        window.setTimeout(() => {
          copyBtn.textContent = 'Copy'
        }, 1400)
      })
      head.append(langSpan, copyBtn)
      const pre = document.createElement('pre')
      pre.className = 'sbz-pre'
      const code = document.createElement('code')
      code.textContent = b.code
      pre.appendChild(code)
      wrap.append(head, pre)
      frag.appendChild(wrap)
    } else if (b.type === 'heading') {
      const h = document.createElement(b.level === 1 ? 'h4' : 'h5')
      h.className = 'sbz-md-h'
      appendInlineDom(h, b.children)
      frag.appendChild(h)
    } else if (b.type === 'quote') {
      const q = document.createElement('blockquote')
      q.className = 'sbz-md-quote'
      appendLineGroup(q, b.lines)
      frag.appendChild(q)
    } else if (b.type === 'list') {
      const list = document.createElement(b.ordered ? 'ol' : 'ul')
      list.className = 'sbz-md-list'
      for (const item of b.items) {
        const li = document.createElement('li')
        appendInlineDom(li, item)
        list.appendChild(li)
      }
      frag.appendChild(list)
    } else {
      const p = document.createElement('p')
      p.className = 'sbz-md-p'
      appendLineGroup(p, b.lines)
      frag.appendChild(p)
    }
  }

  container.replaceChildren(frag)
}
