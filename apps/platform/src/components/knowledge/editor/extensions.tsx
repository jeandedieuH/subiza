import { useLingui } from '@lingui/react/macro'
import { Node } from '@tiptap/core'
import { Image } from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import { type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import { type PointerEvent as ReactPointerEvent, useRef } from 'react'

function ResizableImageView({ node, selected, updateAttributes }: NodeViewProps) {
  const { t } = useLingui()
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null)
  const width = Number(node.attrs.width ?? 0) || undefined

  function startResize(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.stopPropagation()
    const target = event.currentTarget.parentElement?.querySelector('img')
    dragState.current = {
      startX: event.clientX,
      startWidth: target?.getBoundingClientRect().width || width || 480
    }

    const onMove = (moveEvent: PointerEvent) => {
      const state = dragState.current
      if (!state) return
      const nextWidth = Math.max(
        120,
        Math.min(1200, Math.round(state.startWidth + moveEvent.clientX - state.startX))
      )
      updateAttributes({ width: nextWidth })
    }
    const onEnd = () => {
      dragState.current = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd, { once: true })
  }

  return (
    <NodeViewWrapper className={`kb-image-node ${selected ? 'is-selected' : ''}`}>
      <img
        src={String(node.attrs.src ?? '')}
        alt={String(node.attrs.alt ?? '')}
        title={String(node.attrs.title ?? '')}
        width={width}
        height={Number(node.attrs.height ?? 0) || undefined}
        draggable={false}
      />
      {selected ? (
        <button
          type="button"
          className="kb-image-resize-handle"
          aria-label={t`Resize image`}
          contentEditable={false}
          onPointerDown={startResize}
        />
      ) : null}
    </NodeViewWrapper>
  )
}

export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width'),
        renderHTML: (attributes) => (attributes.width ? { width: attributes.width } : {})
      },
      height: {
        default: null,
        parseHTML: (element) => element.getAttribute('height'),
        renderHTML: (attributes) => (attributes.height ? { height: attributes.height } : {})
      }
    }
  },
  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageView)
  }
}).configure({ inline: false, allowBase64: false })

/** Direct MP4/media-file node; canonical Markdown intentionally uses restricted raw HTML. */
export const KbVideo = Node.create({
  name: 'kbVideo',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      poster: { default: null },
      width: { default: null },
      height: { default: null }
    }
  },
  parseHTML() {
    return [{ tag: 'video[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'video',
      { ...HTMLAttributes, controls: true, playsinline: 'true', preload: 'metadata' }
    ]
  }
})

/** Generic sandboxed provider embed for YouTube, Vimeo, and Loom iframes. */
export const KbEmbed = Node.create({
  name: 'kbEmbed',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      provider: { default: null },
      title: { default: 'Video embed' }
    }
  },
  parseHTML() {
    return [{ tag: 'iframe[src]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'iframe',
      {
        ...HTMLAttributes,
        width: 640,
        height: 360,
        frameborder: '0',
        loading: 'lazy',
        allowfullscreen: 'true',
        sandbox: 'allow-scripts allow-same-origin allow-presentation'
      }
    ]
  }
})

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      kind: {
        default: 'NOTE',
        parseHTML: (element) => element.getAttribute('data-callout') ?? 'NOTE',
        renderHTML: (attributes) => ({ 'data-callout': attributes.kind })
      }
    }
  },
  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', { ...HTMLAttributes, class: 'kb-callout' }, 0]
  }
})

export const KbTableKit = TableKit.configure({
  table: { resizable: true, lastColumnResizable: true, cellMinWidth: 96 }
})

export function normalizeVideoEmbedUrl(value: string): { src: string; provider: string } | null {
  try {
    const url = new URL(value.trim())
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0]
      return id ? { src: `https://www.youtube.com/embed/${id}`, provider: 'youtube' } : null
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (url.pathname.startsWith('/embed/')) return { src: url.toString(), provider: 'youtube' }
      const id = url.searchParams.get('v')
      return id ? { src: `https://www.youtube.com/embed/${id}`, provider: 'youtube' } : null
    }
    if (host === 'vimeo.com') {
      const id = url.pathname.split('/').filter(Boolean)[0]
      return id ? { src: `https://player.vimeo.com/video/${id}`, provider: 'vimeo' } : null
    }
    if (host === 'player.vimeo.com') return { src: url.toString(), provider: 'vimeo' }
    if (host === 'loom.com') {
      const parts = url.pathname.split('/').filter(Boolean)
      const id = parts[0] === 'share' || parts[0] === 'embed' ? parts[1] : null
      return id ? { src: `https://www.loom.com/embed/${id}`, provider: 'loom' } : null
    }
    return null
  } catch {
    return null
  }
}
