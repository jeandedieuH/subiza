import { Trans, useLingui } from '@lingui/react/macro'
import { Placeholder } from '@tiptap/extensions'
import { type Editor, EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold,
  Code,
  Columns3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  PanelTop,
  Quote,
  Rows3,
  SquareCode,
  Table as TableIcon,
  Trash2,
  Video
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { uploadKbMedia } from '@/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import {
  Callout,
  KbEmbed,
  KbTableKit,
  KbVideo,
  normalizeVideoEmbedUrl,
  ResizableImage
} from './extensions'
import { editorJsonToMarkdown, markdownToEditorHtml } from './markdown'

const MAX_MEDIA_BYTES = 40 * 1024 * 1024

interface SlashState {
  from: number
  to: number
  query: string
}

interface UploadState {
  file: File
  kind: 'image' | 'video'
  progress: number
  error: string | null
}

function getSlashState(editor: Editor): SlashState | null {
  const { selection } = editor.state
  if (!selection.empty) return null
  const { $from } = selection
  if (!$from.parent.isTextblock) return null
  const before = $from.parent.textBetween(
    Math.max(0, $from.parentOffset - 48),
    $from.parentOffset,
    undefined,
    '\ufffc'
  )
  const match = /(?:^|\s)\/([a-z]*)$/.exec(before)
  if (!match) return null
  const query = match[1] ?? ''
  return { from: $from.pos - query.length - 1, to: $from.pos, query }
}

function ToolbarButton({
  active,
  label,
  onClick,
  children
}: {
  active?: boolean
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn('h-8 w-8', active && 'bg-accent text-foreground')}
    >
      {children}
    </Button>
  )
}

export function KbBlockEditor({
  workspaceId,
  portalId,
  initialMarkdown,
  onChange
}: {
  workspaceId: string
  portalId?: string | null | undefined
  initialMarkdown: string
  onChange: (markdown: string) => void
}) {
  const { t } = useLingui()
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const videoInputRef = useRef<HTMLInputElement | null>(null)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [upload, setUpload] = useState<UploadState | null>(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] } }),
      Placeholder.configure({
        placeholder: t`Write the article… Type / for blocks, or drag the resize handle on an image.`
      }),
      KbTableKit,
      ResizableImage,
      KbVideo,
      KbEmbed,
      Callout
    ],
    content: markdownToEditorHtml(initialMarkdown),
    editorProps: {
      attributes: {
        class: 'tiptap kb-editor-content min-h-[320px] px-4 py-3 focus:outline-none'
      }
    },
    onUpdate: ({ editor: activeEditor }) => {
      onChange(editorJsonToMarkdown(activeEditor.getJSON()))
      setSlash(getSlashState(activeEditor))
    },
    onSelectionUpdate: ({ editor: activeEditor }) => setSlash(getSlashState(activeEditor))
  })

  const insertUpload = useCallback(
    (kind: 'image' | 'video', url: string, filename: string) => {
      if (!editor) return
      const content =
        kind === 'image'
          ? { type: 'image', attrs: { src: url, alt: filename.replace(/\.[^.]+$/, '') } }
          : { type: 'kbVideo', attrs: { src: url } }
      editor.chain().focus().insertContent(content).run()
    },
    [editor]
  )

  const startUpload = useCallback(
    async (file: File, kind: 'image' | 'video') => {
      if (!workspaceId) return
      if (file.size > MAX_MEDIA_BYTES) {
        toast.error(t`Media exceeds 40 MB`, t`Choose a smaller file before uploading.`)
        return
      }
      if (kind === 'video' && file.type !== 'video/mp4') {
        toast.error(t`Only MP4 videos are supported`, t`Convert the video to MP4 and retry.`)
        return
      }
      if (kind === 'image' && !file.type.startsWith('image/')) {
        toast.error(t`Only image files are supported`)
        return
      }

      setUpload({ file, kind, progress: 0, error: null })
      try {
        const result = await uploadKbMedia({
          workspaceId,
          file,
          ...(portalId ? { portalId } : {}),
          altText: file.name.replace(/\.[^.]+$/, ''),
          onProgress: (progress) =>
            setUpload((current) => (current?.file === file ? { ...current, progress } : current))
        })
        insertUpload(kind, result.media.url, file.name)
        setUpload(null)
      } catch (error) {
        setUpload((current) =>
          current?.file === file
            ? { ...current, error: error instanceof Error ? error.message : t`Upload failed` }
            : current
        )
      }
    },
    [insertUpload, portalId, t, workspaceId]
  )

  const insertEmbed = useCallback(() => {
    const value = window.prompt(t`Paste a YouTube, Vimeo, or Loom URL`)
    if (!value || !editor) return
    const embed = normalizeVideoEmbedUrl(value)
    if (!embed) {
      toast.error(t`Unsupported video URL`, t`Use a YouTube, Vimeo, or Loom share/embed URL.`)
      return
    }
    editor.chain().focus().insertContent({ type: 'kbEmbed', attrs: embed }).run()
  }, [editor, t])

  const insertLink = useCallback(() => {
    if (!editor) return
    const previous = String(editor.getAttributes('link').href ?? '')
    const href = window.prompt(t`Link URL`, previous)
    if (href === null) return
    if (!href.trim()) editor.chain().focus().unsetLink().run()
    else editor.chain().focus().setLink({ href: href.trim() }).run()
  }, [editor, t])

  const commands = useMemo(
    () => [
      {
        id: 'table',
        label: t({ message: 'Table', comment: 'Slash command label for inserting a table' }),
        description: t`Insert a 3 × 2 table`,
        run: () =>
          editor?.chain().focus().insertTable({ rows: 2, cols: 3, withHeaderRow: true }).run()
      },
      {
        id: 'callout',
        label: t({
          message: 'Callout',
          comment: 'Slash command label for inserting a callout box'
        }),
        description: t`Highlight an important note`,
        run: () =>
          editor
            ?.chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { kind: 'NOTE' },
              content: [{ type: 'paragraph' }]
            })
            .run()
      },
      {
        id: 'code',
        label: t`Code block`,
        description: t`Insert a fenced code block`,
        run: () => editor?.chain().focus().toggleCodeBlock().run()
      },
      {
        id: 'image',
        label: t({ message: 'Image', comment: 'Slash command label for uploading an image' }),
        description: t`Upload an image`,
        run: () => imageInputRef.current?.click()
      },
      {
        id: 'video',
        label: t({ message: 'Video', comment: 'Slash command label for uploading a video' }),
        description: t`Upload an MP4 up to 40 MB`,
        run: () => videoInputRef.current?.click()
      }
    ],
    [editor, t]
  )

  const filteredCommands = useMemo(() => {
    if (!slash) return []
    const query = slash.query.toLowerCase()
    return commands.filter(
      (command) => command.id.includes(query) || command.label.toLowerCase().includes(query)
    )
  }, [commands, slash])

  function runSlashCommand(command: (typeof commands)[number]) {
    if (!editor || !slash) return
    editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run()
    setSlash(null)
    command.run()
  }

  if (!editor) return null

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background/70">
      <div className="flex flex-wrap items-center gap-1 border-b border-border/80 bg-muted/20 px-2 py-1.5">
        <ToolbarButton
          label={t({ message: 'Bold', comment: 'Editor toolbar button for bold text' })}
          active={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t({ message: 'Italic', comment: 'Editor toolbar button for italic text' })}
          active={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Inline code`}
          active={editor.isActive('code')}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code className="h-3.5 w-3.5" />
        </ToolbarButton>
        <span className="mx-1 h-5 w-px bg-border" />
        <ToolbarButton
          label={t`Bulleted list`}
          active={editor.isActive('bulletList')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Numbered list`}
          active={editor.isActive('orderedList')}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t({ message: 'Quote', comment: 'Editor toolbar button for blockquote' })}
          active={editor.isActive('blockquote')}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t({ message: 'Link', comment: 'Editor toolbar button for inserting a link' })}
          active={editor.isActive('link')}
          onClick={insertLink}
        >
          <LinkIcon className="h-3.5 w-3.5" />
        </ToolbarButton>
        <span className="mx-1 h-5 w-px bg-border" />
        <ToolbarButton
          label={t`Insert table`}
          active={editor.isActive('table')}
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 2, cols: 3, withHeaderRow: true }).run()
          }
        >
          <TableIcon className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Add row`}
          onClick={() => editor.chain().focus().addRowAfter().run()}
        >
          <Rows3 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Add column`}
          onClick={() => editor.chain().focus().addColumnAfter().run()}
        >
          <Columns3 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Delete table`}
          onClick={() => editor.chain().focus().deleteTable().run()}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <span className="mx-1 h-5 w-px bg-border" />
        <ToolbarButton label={t`Upload image`} onClick={() => imageInputRef.current?.click()}>
          <ImageIcon className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton label={t`Upload MP4`} onClick={() => videoInputRef.current?.click()}>
          <Video className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton label={t`Embed YouTube, Vimeo, or Loom`} onClick={insertEmbed}>
          <PanelTop className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label={t`Code block`}
          active={editor.isActive('codeBlock')}
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
        >
          <SquareCode className="h-3.5 w-3.5" />
        </ToolbarButton>
      </div>

      <div className="relative">
        <EditorContent editor={editor} />
        {slash && filteredCommands.length > 0 ? (
          <div className="absolute left-4 top-4 z-20 w-64 overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
            {filteredCommands.map((command) => (
              <button
                key={command.id}
                type="button"
                className="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-accent"
                onClick={() => runSlashCommand(command)}
              >
                <span className="text-xs font-medium text-foreground">/{command.id}</span>
                <span className="text-[11px] text-muted-foreground">{command.description}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {upload ? (
        <div className="flex items-center gap-3 border-t border-border/80 px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 truncate text-muted-foreground">
            {upload.error ? (
              <Trans comment="Prefix before filename when media upload fails">
                Upload failed: {upload.file.name}
              </Trans>
            ) : (
              <Trans comment="Prefix before filename while media upload is in progress">
                Uploading {upload.file.name}
              </Trans>
            )}
          </span>
          {upload.error ? (
            <>
              <span className="text-destructive">{upload.error}</span>
              <Button
                size="xs"
                variant="outline"
                onClick={() => void startUpload(upload.file, upload.kind)}
              >
                <Trans comment="Button to retry a failed media upload">Retry</Trans>
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setUpload(null)}>
                <Trans comment="Button to dismiss a failed media upload banner">Dismiss</Trans>
              </Button>
            </>
          ) : (
            <>
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${upload.progress}%` }}
                />
              </div>
              <span className="w-9 text-right font-mono text-muted-foreground">
                {upload.progress}%
              </span>
            </>
          )}
        </div>
      ) : null}

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void startUpload(file, 'image')
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4"
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void startUpload(file, 'video')
        }}
      />
    </div>
  )
}
