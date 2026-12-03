import type { AttachmentDto, ConversationChannel } from '@subiza/shared'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Eye, Paperclip, Pencil, Send, Sparkles, StickyNote, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EmailComposerFields } from '@/components/composer/email-composer-fields'
import { EmailPreviewPane } from '@/components/composer/email-preview-pane'
import { Button } from '@/components/ui/button'
import { createCopilotDraft, uploadAttachment } from '@/lib/api'
import { type ComposerMode, useInboxStore } from '@/stores/inbox-store'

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
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const typingTimeoutRef = useRef<number | null>(null)
  const submitRef = useRef<(resolveAfterSend?: boolean) => void>(() => {})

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
              ? 'Add an internal note visible only to teammates... (Cmd/Ctrl+Enter to post)'
              : 'Write a public reply... (Cmd/Ctrl+Enter to send, Shift+Cmd/Ctrl+Enter to send & resolve)'
        })
      ],
      content: currentDraft,
      editorProps: {
        attributes: {
          class:
            'min-h-[76px] max-h-44 overflow-y-auto px-3 py-2 text-xs text-foreground focus:outline-none'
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
        onTypingChange(composerMode === 'reply' && hasText)
        if (typingTimeoutRef.current !== null) window.clearTimeout(typingTimeoutRef.current)
        typingTimeoutRef.current = window.setTimeout(() => onTypingChange(false), 3000)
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

    onTypingChange(false)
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
      setCopilotError(error instanceof Error ? error.message : 'Copilot draft failed')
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
      setUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setIsUploading(false)
    }
  }

  function switchMode(mode: ComposerMode) {
    setComposerMode(mode)
    if (mode === 'note') onTypingChange(false)
  }

  const isNote = composerMode === 'note'

  return (
    <div className={`border-t border-border p-3 ${isNote ? 'bg-warning-subtle/50' : 'bg-card'}`}>
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            onClick={() => switchMode('reply')}
            className={`rounded px-2.5 py-1 type-caption font-medium transition-colors ${
              !isNote
                ? 'bg-accent text-accent-foreground'
                : 'text-subtle-foreground hover:text-foreground'
            }`}
          >
            Public Reply
          </button>
          <button
            type="button"
            onClick={() => switchMode('note')}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 type-caption font-medium transition-colors ${
              isNote
                ? 'bg-warning-subtle text-warning'
                : 'text-subtle-foreground hover:text-foreground'
            }`}
          >
            <StickyNote className="h-3 w-3" />
            Internal Note
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isEmailChannel && !isNote ? (
            <div className="flex items-center gap-0.5 rounded border border-border bg-background p-0.5">
              <button
                type="button"
                onClick={() => setIsPreviewMode(false)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 type-micro font-medium ${
                  !isPreviewMode
                    ? 'bg-accent text-accent-foreground'
                    : 'text-subtle-foreground hover:text-foreground'
                }`}
              >
                <Pencil className="h-2.5 w-2.5" />
                Write
              </button>
              <button
                type="button"
                onClick={() => setIsPreviewMode(true)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 type-micro font-medium ${
                  isPreviewMode
                    ? 'bg-accent text-accent-foreground'
                    : 'text-subtle-foreground hover:text-foreground'
                }`}
              >
                <Eye className="h-2.5 w-2.5" />
                Preview
              </button>
            </div>
          ) : null}
          <span className="type-micro text-subtle-foreground">
            {isNote
              ? 'Private to workspace agents'
              : isEmailChannel
                ? 'Delivered via Email'
                : 'Delivered live to customer'}
          </span>
        </div>
      </div>

      <div
        className={`overflow-hidden rounded-md border bg-background ${
          isNote ? 'border-warning/40' : 'border-border'
        }`}
      >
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
          <div className="flex flex-wrap gap-1.5 border-t border-border px-3 py-1.5">
            {pendingAttachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 rounded bg-muted px-2 py-0.5 type-caption text-muted-foreground"
              >
                {att.mimeType.startsWith('image/') ? (
                  <img src={att.url} alt={att.filename} className="h-4 w-4 rounded object-cover" />
                ) : null}
                {att.filename}
                <button
                  type="button"
                  onClick={() =>
                    setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  aria-label={`Remove ${att.filename}`}
                  className="text-subtle-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="flex items-center justify-between border-t border-border px-2.5 py-1.5">
          <div className="flex items-center gap-2">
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
            {!isNote ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isGeneratingCopilot}
                onClick={() => void handleCopilotDraft()}
                className="h-7 gap-1 px-2 type-caption"
                data-testid="copilot-draft-button"
              >
                <Sparkles className="h-3 w-3" />
                {isGeneratingCopilot ? 'Drafting...' : 'Copilot'}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-7 gap-1 px-2 type-caption"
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
                size="sm"
                disabled={isSending}
                onClick={() => void handleSubmit(true)}
                className="h-7 type-caption"
              >
                Send & Resolve
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={isSending}
              onClick={() => void handleSubmit(false)}
              className="h-7 gap-1 type-caption"
            >
              <Send className="h-3 w-3" />
              {isNote ? 'Add Note' : 'Send'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
