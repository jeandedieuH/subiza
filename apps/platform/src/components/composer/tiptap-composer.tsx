import type { AttachmentDto, ConversationChannel } from '@subiza/shared'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold,
  Code,
  Eye,
  Italic,
  List,
  ListOrdered,
  Paperclip,
  Pencil,
  Quote,
  Send,
  Sparkles,
  StickyNote,
  X
} from 'lucide-react'
import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react'
import { EmailComposerFields } from '@/components/composer/email-composer-fields'
import { EmailPreviewPane } from '@/components/composer/email-preview-pane'
import { Button } from '@/components/ui/button'
import { createCopilotDraft, uploadAttachment } from '@/lib/api'
import { cn } from '@/lib/utils'
import { type ComposerMode, useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

interface TiptapComposerProps {
  workspaceId: string
  conversationId: string
  channel: ConversationChannel
  defaultSubject?: string | null
  isSending: boolean
  onSend: (input: {
    bodyMarkdown: string
    visibility: 'public' | 'internal'
    attachmentIds: string[]
    resolveAfterSend?: boolean
    emailSubject?: string
    emailCc?: string[]
    emailBcc?: string[]
  }) => Promise<void>
  onTypingChange: (isTyping: boolean) => void
}

function htmlToPlainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent ?? '').trim()
}

export function TiptapComposer({
  workspaceId,
  conversationId,
  channel,
  defaultSubject,
  isSending,
  onSend,
  onTypingChange
}: TiptapComposerProps) {
  const {
    composerMode,
    composerFocusTick,
    draftsByConversation,
    setComposerMode,
    setDraft,
    clearDraft
  } = useInboxStore()

  const isEmailChannel = channel === 'email'
  const [emailSubject, setEmailSubject] = useState(defaultSubject ?? '')
  const [emailCc, setEmailCc] = useState<string[]>([])
  const [emailBcc, setEmailBcc] = useState<string[]>([])
  const [isPreviewMode, setIsPreviewMode] = useState(false)
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDto[]>([])
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isGeneratingCopilot, setIsGeneratingCopilot] = useState(false)
  const [copilotError, setCopilotError] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const typingTimeoutRef = useRef<number | null>(null)
  const isTypingRef = useRef(false)
  const onTypingChangeRef = useRef(onTypingChange)
  onTypingChangeRef.current = onTypingChange
  const submitRef = useRef<(resolveAfterSend?: boolean) => void>(() => {})

  const stopTyping = useCallback(() => {
    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = null
    }
    if (isTypingRef.current) {
      isTypingRef.current = false
      onTypingChangeRef.current(false)
    }
  }, [])

  useEffect(() => {
    if (!conversationId) return
    return () => {
      stopTyping()
    }
  }, [conversationId, stopTyping])

  useEffect(() => {
    if (!conversationId) return
    setEmailSubject(defaultSubject ?? '')
    setEmailCc([])
    setEmailBcc([])
    setIsPreviewMode(false)
  }, [conversationId, defaultSubject])

  const currentDraft =
    composerMode === 'reply'
      ? (draftsByConversation[conversationId]?.replyHtml ?? '')
      : (draftsByConversation[conversationId]?.noteHtml ?? '')

  const editor = useEditor(
    {
      extensions: [
        StarterKit,
        Placeholder.configure({
          placeholder:
            composerMode === 'note'
              ? 'Add an internal note visible only to teammates... (⌘Enter to post)'
              : 'Write a public reply... (⌘Enter to send, ⇧⌘Enter to send & resolve)'
        })
      ],
      content: currentDraft,
      editorProps: {
        attributes: {
          class:
            'min-h-[82px] max-h-44 overflow-y-auto px-3.5 py-2.5 text-[13px] leading-relaxed text-foreground focus:outline-none'
        },
        handleKeyDown: (_view, event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            submitRef.current(event.shiftKey && composerMode === 'reply')
            return true
          }
          return false
        }
      },
      onUpdate: ({ editor: activeEditor }) => {
        const html = activeEditor.getHTML()
        setDraft(conversationId, composerMode, html)

        const hasText = activeEditor.getText().trim().length > 0
        const nextTyping = composerMode === 'reply' && hasText
        isTypingRef.current = nextTyping
        onTypingChangeRef.current(nextTyping)
        if (typingTimeoutRef.current !== null) {
          window.clearTimeout(typingTimeoutRef.current)
          typingTimeoutRef.current = null
        }
        if (nextTyping) {
          typingTimeoutRef.current = window.setTimeout(() => {
            typingTimeoutRef.current = null
            isTypingRef.current = false
            onTypingChangeRef.current(false)
          }, 3000)
        }
      }
    },
    [conversationId, composerMode]
  )

  useEffect(() => {
    if (composerFocusTick > 0 && editor) {
      editor.commands.focus('end')
    }
  }, [composerFocusTick, editor])

  async function handleSubmit(resolveAfterSend = false) {
    if (!editor || isSending) return
    const text = editor.getText().trim() || htmlToPlainText(editor.getHTML())
    if (!text) return

    stopTyping()
    await onSend({
      bodyMarkdown: text,
      visibility: composerMode === 'note' ? 'internal' : 'public',
      attachmentIds: pendingAttachments.map((a) => a.id),
      ...(resolveAfterSend ? { resolveAfterSend: true } : {}),
      ...(isEmailChannel && composerMode === 'reply'
        ? {
            ...(emailSubject.trim() ? { emailSubject: emailSubject.trim() } : {}),
            ...(emailCc.length > 0 ? { emailCc } : {}),
            ...(emailBcc.length > 0 ? { emailBcc } : {})
          }
        : {})
    })
    editor.commands.clearContent()
    clearDraft(conversationId, composerMode)
    setPendingAttachments([])
    setIsPreviewMode(false)
  }

  submitRef.current = (resolveAfterSend = false) => {
    void handleSubmit(resolveAfterSend)
  }

  function markdownToEditorHtml(markdown: string): string {
    const escapeHtml = (value: string) =>
      value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    return markdown
      .split(/\n{2,}/)
      .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
      .join('')
  }

  async function handleCopilotDraft() {
    if (!editor || isGeneratingCopilot) return
    setCopilotError(null)
    setIsGeneratingCopilot(true)
    try {
      const result = await createCopilotDraft({ workspaceId, conversationId })
      editor.commands.setContent(markdownToEditorHtml(result.draft.draftMarkdown))
      setDraft(conversationId, composerMode, editor.getHTML())
      editor.commands.focus('end')
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Copilot draft failed'
      setCopilotError(msg)
      toast.error('Copilot draft failed', msg)
    } finally {
      setIsGeneratingCopilot(false)
    }
  }

  async function handleFileSelect(file: File) {
    setUploadError(null)
    setIsUploading(true)
    try {
      const res = await uploadAttachment({ workspaceId, file })
      setPendingAttachments((prev) => [...prev, res.attachment])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed'
      setUploadError(msg)
      toast.error('Attachment upload failed', msg)
    } finally {
      setIsUploading(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDraggingFile(false)
    const file = event.dataTransfer.files?.[0]
    if (file) void handleFileSelect(file)
  }

  function switchMode(mode: ComposerMode) {
    setComposerMode(mode)
    if (mode === 'note') stopTyping()
  }

  const isNote = composerMode === 'note'

  return (
    <div className="shrink-0 border-t border-border/80 bg-card/50 px-4 py-3">
      <div className="mx-auto max-w-3xl">
        <section
          aria-label="Message composer"
          onDragOver={(e) => {
            e.preventDefault()
            setIsDraggingFile(true)
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          className={cn(
            'relative overflow-hidden rounded-xl border transition-[border-color,background-color] duration-150 surface-elevated',
            isDraggingFile
              ? 'border-primary bg-primary-subtle/30'
              : isNote
                ? 'border-warning/45 bg-warning-subtle/30'
                : 'border-border/90 bg-card'
          )}
        >
          {/* Mode + Delivery Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
            <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/80 p-0.5">
              <button
                type="button"
                onClick={() => switchMode('reply')}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 type-caption font-medium transition-colors',
                  !isNote
                    ? 'bg-accent text-foreground shadow-sm'
                    : 'text-subtle-foreground hover:text-foreground'
                )}
              >
                Public Reply
              </button>
              <button
                type="button"
                onClick={() => switchMode('note')}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 type-caption font-medium transition-colors',
                  isNote
                    ? 'bg-warning-subtle text-warning shadow-sm'
                    : 'text-subtle-foreground hover:text-foreground'
                )}
              >
                <StickyNote className="h-3 w-3" />
                Internal Note
              </button>
            </div>

            <div className="flex items-center gap-2">
              {isEmailChannel && !isNote ? (
                <div className="flex items-center gap-0.5 rounded-lg border border-border/80 bg-background/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => setIsPreviewMode(false)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 type-micro font-medium',
                      !isPreviewMode
                        ? 'bg-accent text-foreground'
                        : 'text-subtle-foreground hover:text-foreground'
                    )}
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    Write
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPreviewMode(true)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 type-micro font-medium',
                      isPreviewMode
                        ? 'bg-accent text-foreground'
                        : 'text-subtle-foreground hover:text-foreground'
                    )}
                  >
                    <Eye className="h-2.5 w-2.5" />
                    Preview
                  </button>
                </div>
              ) : null}

              <span className="hidden sm:inline type-micro text-subtle-foreground">
                {isNote
                  ? 'Private to workspace agents'
                  : isEmailChannel
                    ? 'Delivered via Email'
                    : 'Delivered live to customer'}
              </span>
            </div>
          </div>

          {isEmailChannel && !isNote ? (
            <EmailComposerFields
              subject={emailSubject}
              cc={emailCc}
              bcc={emailBcc}
              onSubjectChange={setEmailSubject}
              onCcChange={setEmailCc}
              onBccChange={setEmailBcc}
            />
          ) : null}

          {isEmailChannel && !isNote && isPreviewMode ? (
            <EmailPreviewPane
              workspaceId={workspaceId}
              subject={emailSubject}
              bodyMarkdown={editor?.getText().trim() || htmlToPlainText(currentDraft)}
            />
          ) : (
            <EditorContent editor={editor} />
          )}

          {pendingAttachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 border-t border-border/70 px-3 py-2">
              {pendingAttachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/80 px-2 py-1 type-caption text-muted-foreground"
                >
                  {att.mimeType.startsWith('image/') ? (
                    <img
                      src={att.url}
                      alt={att.filename}
                      className="h-4 w-4 rounded object-cover"
                    />
                  ) : null}
                  <span className="max-w-[160px] truncate">{att.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    aria-label={`Remove ${att.filename}`}
                    className="cursor-pointer text-subtle-foreground hover:text-foreground"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {/* Bottom Formatting + Actions Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-background/40 px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleFileSelect(file)
                  e.target.value = ''
                }}
              />

              {!isPreviewMode && editor ? (
                <div className="mr-1 hidden sm:flex items-center gap-0.5 border-r border-border/70 pr-2">
                  <button
                    type="button"
                    aria-label="Bold"
                    onClick={() => editor.chain().focus().toggleBold().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('bold') && 'bg-accent text-foreground'
                    )}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Italic"
                    onClick={() => editor.chain().focus().toggleItalic().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('italic') && 'bg-accent text-foreground'
                    )}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Inline code"
                    onClick={() => editor.chain().focus().toggleCode().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('code') && 'bg-accent text-foreground'
                    )}
                  >
                    <Code className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Bullet list"
                    onClick={() => editor.chain().focus().toggleBulletList().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('bulletList') && 'bg-accent text-foreground'
                    )}
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Numbered list"
                    onClick={() => editor.chain().focus().toggleOrderedList().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('orderedList') && 'bg-accent text-foreground'
                    )}
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Quote"
                    onClick={() => editor.chain().focus().toggleBlockquote().run()}
                    className={cn(
                      'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground',
                      editor.isActive('blockquote') && 'bg-accent text-foreground'
                    )}
                  >
                    <Quote className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}

              {!isNote ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={isGeneratingCopilot}
                  onClick={() => void handleCopilotDraft()}
                  className="text-primary-text hover:bg-primary-subtle/70 hover:text-primary-text"
                  data-testid="copilot-draft-button"
                >
                  <Sparkles className="h-3 w-3" />
                  {isGeneratingCopilot ? 'Drafting...' : 'Copilot'}
                </Button>
              ) : null}

              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-3 w-3" />
                {isUploading ? 'Uploading...' : 'Attach'}
              </Button>

              {uploadError ? (
                <span className="type-caption text-destructive">{uploadError}</span>
              ) : null}
              {copilotError ? (
                <span className="type-caption text-destructive">{copilotError}</span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {!isNote ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  disabled={isSending}
                  onClick={() => void handleSubmit(true)}
                >
                  Send &amp; Resolve
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                disabled={isSending}
                onClick={() => void handleSubmit(false)}
              >
                <Send className="h-3 w-3" />
                {isNote ? 'Add Note' : 'Send'}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
