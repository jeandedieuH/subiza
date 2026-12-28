import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import type {
  AiEditorAction,
  AttachmentDto,
  ConversationChannel,
  MacroDto,
  WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold,
  Code,
  Eye,
  Italic,
  Languages,
  List,
  ListOrdered,
  Paperclip,
  Pencil,
  Play,
  Quote,
  Send,
  Smile,
  Sparkles,
  StickyNote,
  Wand2,
  X,
  Zap
} from 'lucide-react'
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EmailComposerFields } from '@/components/composer/email-composer-fields'
import { EmailPreviewPane } from '@/components/composer/email-preview-pane'
import { Button } from '@/components/ui/button'
import {
  buildApiUrl,
  createCopilotDraft,
  fetchMacros,
  runEditorAssistApi,
  runMacroOnConversation,
  translateTextApi,
  uploadAttachment
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { type ComposerMode, useInboxStore } from '@/stores/inbox-store'
import { toast } from '@/stores/toast-store'

const SUPPORT_EMOJIS = [
  { key: 'smile', char: '😊' },
  { key: 'thumbsup', char: '👍' },
  { key: 'check', char: '✅' },
  { key: 'sparkles', char: '✨' },
  { key: 'wave', char: '👋' },
  { key: 'pray', char: '🙏' },
  { key: 'rocket', char: '🚀' },
  { key: 'eyes', char: '👀' },
  { key: 'heart', char: '❤️' },
  { key: 'tada', char: '🎉' }
] as const

const EDITOR_AI_ACTIONS: ReadonlyArray<{ action: AiEditorAction; label: MessageDescriptor }> = [
  { action: 'rephrase', label: msg({ message: 'Rephrase', comment: 'Editor AI rewrite action' }) },
  {
    action: 'fix_grammar',
    label: msg({ message: 'Fix Grammar', comment: 'Editor AI rewrite action' })
  },
  { action: 'expand', label: msg({ message: 'Expand', comment: 'Editor AI rewrite action' }) },
  { action: 'shorten', label: msg({ message: 'Shorten', comment: 'Editor AI rewrite action' }) },
  {
    action: 'tone_friendly',
    label: msg({ message: 'Friendly Tone', comment: 'Editor AI rewrite action' })
  },
  {
    action: 'tone_formal',
    label: msg({ message: 'Formal Tone', comment: 'Editor AI rewrite action' })
  },
  {
    action: 'summarize_thread',
    label: msg({ message: 'Summarize Thread', comment: 'Editor AI action to summarize thread' })
  }
] as const

interface TiptapComposerProps {
  workspaceId: string
  conversationId: string
  channel: ConversationChannel
  contactLocale?: string | undefined
  defaultSubject?: string | null
  members?: WorkspaceMemberSummaryDto[]
  liquidContext?: {
    contactName?: string | null
    contactEmail?: string | null
    conversationSubject?: string | null
    agentName?: string
    workspaceName?: string
  }
  replyTo?: { id: string; author: string; excerpt: string } | null
  onClearReply?: (() => void) | undefined
  isSending: boolean
  onSend: (input: {
    bodyMarkdown: string
    visibility: 'public' | 'internal'
    attachmentIds: string[]
    replyToEventId?: string
    resolveAfterSend?: boolean
    emailSubject?: string
    emailCc?: string[]
    emailBcc?: string[]
  }) => Promise<void>
  onTypingChange: (isTyping: boolean) => void
}

function serializeNodeToMarkdown(node: ChildNode): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? ''
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()
  const children = Array.from(el.childNodes).map(serializeNodeToMarkdown).join('')

  if (tag === 'br') return '\n'
  if (tag === 'strong' || tag === 'b') return children ? `**${children}**` : ''
  if (tag === 'em' || tag === 'i') return children ? `*${children}*` : ''
  if (tag === 'code') {
    if (el.parentElement?.tagName.toLowerCase() === 'pre') return children
    return children ? `\`${children}\`` : ''
  }
  if (tag === 'pre') return `\n\`\`\`\n${children.replace(/\n$/, '')}\n\`\`\`\n\n`
  if (tag === 'blockquote') {
    const quoted = children
      .trim()
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')
    return quoted ? `${quoted}\n\n` : ''
  }
  if (tag === 'ul') {
    const items = Array.from(el.children)
      .map((li) => `- ${Array.from(li.childNodes).map(serializeNodeToMarkdown).join('').trim()}`)
      .join('\n')
    return items ? `${items}\n\n` : ''
  }
  if (tag === 'ol') {
    const items = Array.from(el.children)
      .map(
        (li, idx) =>
          `${idx + 1}. ${Array.from(li.childNodes).map(serializeNodeToMarkdown).join('').trim()}`
      )
      .join('\n')
    return items ? `${items}\n\n` : ''
  }
  if (tag === 'a') {
    const href = el.getAttribute('href')
    return href ? `[${children || href}](${href})` : children
  }
  if (tag === 'p' || tag === 'div' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
    const clean = children.trim()
    return clean ? `${clean}\n\n` : ''
  }
  return children
}

function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return Array.from(doc.body.childNodes)
    .map(serializeNodeToMarkdown)
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function markdownToEditorHtml(markdown: string): string {
  const escapeHtml = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return markdown
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
    .join('')
}

export function TiptapComposer({
  workspaceId,
  conversationId,
  channel,
  contactLocale = 'en',
  defaultSubject,
  members = [],
  liquidContext,
  replyTo,
  onClearReply,
  isSending,
  onSend,
  onTypingChange
}: TiptapComposerProps) {
  const { t } = useLingui()
  const {
    composerMode,
    composerFocusTick,
    draftsByConversation,
    pendingComposerInsert,
    setComposerMode,
    setDraft,
    clearDraft,
    clearPendingComposerInsert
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
  const [isAssistingEditor, setIsAssistingEditor] = useState(false)
  const [isTranslatingSend, setIsTranslatingSend] = useState(false)
  const [editorAiOpen, setEditorAiOpen] = useState(false)
  const [copilotError, setCopilotError] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [slashQuery, setSlashQuery] = useState<string | null>(null)
  const [hashQuery, setHashQuery] = useState<string | null>(null)
  const [macroMenuOpen, setMacroMenuOpen] = useState(false)
  const [macroSearch, setMacroSearch] = useState('')
  const [macroHighlightIndex, setMacroHighlightIndex] = useState(0)
  const [liquidQuery, setLiquidQuery] = useState<string | null>(null)
  const [emojiQuery, setEmojiQuery] = useState<string | null>(null)
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState<string | null>(null)

  const macrosQuery = useQuery({
    queryKey: ['macros', workspaceId],
    queryFn: () => fetchMacros(workspaceId),
    enabled: Boolean(workspaceId),
    staleTime: 60_000
  })
  const macros = macrosQuery.data?.macros ?? []

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const typingTimeoutRef = useRef<number | null>(null)
  const isTypingRef = useRef(false)
  const onTypingChangeRef = useRef(onTypingChange)
  onTypingChangeRef.current = onTypingChange
  const submitRef = useRef<(resolveAfterSend?: boolean) => void>(() => {})
  const uploadFilesRef = useRef<(files: File[]) => void>(() => {})
  const macroKeyHandlerRef = useRef<(event: KeyboardEvent) => boolean>(() => false)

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
    setPendingAttachments([])
    setUploadError(null)
    setCopilotError(null)
    setSlashQuery(null)
    setHashQuery(null)
    setMacroMenuOpen(false)
    setMacroSearch('')
    setLiquidQuery(null)
    setEmojiQuery(null)
    setEmojiMenuOpen(false)
    setMentionQuery(null)
  }, [conversationId, defaultSubject])

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return
      setUploadError(null)
      setIsUploading(true)
      try {
        for (const file of files) {
          const res = await uploadAttachment({ workspaceId, file })
          setPendingAttachments((prev) => [...prev, res.attachment])
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : t`Upload failed`
        setUploadError(msg)
        toast.error(t`Attachment upload failed`, msg)
      } finally {
        setIsUploading(false)
      }
    },
    [t, workspaceId]
  )
  uploadFilesRef.current = (files) => {
    void uploadFiles(files)
  }

  const currentDraft =
    composerMode === 'reply'
      ? (draftsByConversation[conversationId]?.replyHtml ?? '')
      : (draftsByConversation[conversationId]?.noteHtml ?? '')

  const composerPlaceholder =
    composerMode === 'note'
      ? t`Add an internal note... (@ to mention teammate, ⌘Enter to post)`
      : t`Write a public reply... (/ insert macro, # run macro, ⌘Enter to send)`

  const editor = useEditor(
    {
      extensions: [
        StarterKit,
        Placeholder.configure({
          placeholder: composerPlaceholder
        })
      ],
      content: currentDraft,
      editorProps: {
        attributes: {
          class:
            'min-h-[82px] max-h-44 overflow-y-auto px-3.5 py-2.5 text-[13px] leading-relaxed text-foreground focus:outline-none'
        },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? [])
          if (files.length === 0) return false
          event.preventDefault()
          uploadFilesRef.current(files)
          return true
        },
        handleKeyDown: (_view, event) => {
          if (macroKeyHandlerRef.current(event)) {
            return true
          }
          if (event.key === 'Escape') {
            setSlashQuery(null)
            setHashQuery(null)
            setMacroMenuOpen(false)
            setLiquidQuery(null)
            setEmojiQuery(null)
            setEmojiMenuOpen(false)
            setMentionQuery(null)
          }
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

        const rawText = activeEditor.getText()
        const cursorPos = activeEditor.state.selection.from
        const textBeforeCursor = activeEditor.state.doc.textBetween(
          Math.max(0, cursorPos - 48),
          cursorPos,
          '\n'
        )
        const slashMatch = /(?:^|\s)\/([a-zA-Z0-9_-]*)$/.exec(textBeforeCursor)
        setSlashQuery(slashMatch ? (slashMatch[1] ?? '') : null)

        const hashMatch = /(?:^|\s)#([a-zA-Z0-9_-]*)$/.exec(textBeforeCursor)
        setHashQuery(hashMatch ? (hashMatch[1] ?? '') : null)
        if (slashMatch || hashMatch) setMacroHighlightIndex(0)

        const liquidMatch = /\{\{([a-zA-Z0-9_.]*)$/.exec(textBeforeCursor)
        setLiquidQuery(liquidMatch ? (liquidMatch[1] ?? '') : null)

        const emojiMatch = /(?:^|\s):([a-zA-Z0-9_]{1,20})$/.exec(textBeforeCursor)
        setEmojiQuery(emojiMatch ? (emojiMatch[1] ?? '') : null)

        const mentionMatch = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(textBeforeCursor)
        setMentionQuery(mentionMatch ? (mentionMatch[1] ?? '') : null)

        const hasText = rawText.trim().length > 0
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
    [conversationId, composerMode, composerPlaceholder]
  )

  useEffect(() => {
    if (!editor || !pendingComposerInsert) return
    editor.commands.setContent(markdownToEditorHtml(pendingComposerInsert.text))
    setDraft(conversationId, 'reply', editor.getHTML())
    editor.commands.focus('end')
    clearPendingComposerInsert()
  }, [clearPendingComposerInsert, conversationId, editor, pendingComposerInsert, setDraft])

  useEffect(() => {
    if (composerFocusTick > 0 && editor) {
      editor.commands.focus('end')
    }
  }, [composerFocusTick, editor])

  const filteredMacros = useMemo(() => {
    const activeQ = slashQuery ?? hashQuery
    if (activeQ === null) return []
    const q = activeQ.toLowerCase()
    return macros
      .filter(
        (m) => m.title.toLowerCase().includes(q) || (m.shortcut?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 8)
  }, [hashQuery, macros, slashQuery])

  const browsableMacros = useMemo(() => {
    const q = macroSearch.trim().toLowerCase()
    if (!q) return macros
    return macros.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.shortcut?.toLowerCase().includes(q) ?? false) ||
        m.bodyMarkdown.toLowerCase().includes(q)
    )
  }, [macroSearch, macros])

  const interpolateMacroBody = useCallback(
    (body: string) => {
      const vars: Record<string, string> = {
        'contact.name': liquidContext?.contactName ?? 'there',
        'contact.email': liquidContext?.contactEmail ?? '',
        'conversation.id': conversationId,
        'conversation.subject': liquidContext?.conversationSubject ?? defaultSubject ?? '',
        'agent.name': liquidContext?.agentName ?? '',
        'workspace.name': liquidContext?.workspaceName ?? ''
      }
      return body.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key: string) =>
        Object.hasOwn(vars, key) ? (vars[key] ?? '') : match
      )
    },
    [conversationId, defaultSubject, liquidContext]
  )

  const liquidVariables = useMemo(() => {
    const items = [
      {
        key: 'contact.name',
        label: t`Contact Name`,
        value: liquidContext?.contactName ?? 'there'
      },
      {
        key: 'contact.email',
        label: t`Contact Email`,
        value: liquidContext?.contactEmail ?? ''
      },
      {
        key: 'conversation.id',
        label: t`Conversation ID`,
        value: conversationId
      },
      {
        key: 'conversation.subject',
        label: t({ message: 'Subject', comment: 'Liquid variable label for conversation subject' }),
        value: liquidContext?.conversationSubject ?? defaultSubject ?? ''
      },
      {
        key: 'agent.name',
        label: t`Your Name`,
        value: liquidContext?.agentName ?? ''
      },
      {
        key: 'workspace.name',
        label: t`Workspace Name`,
        value: liquidContext?.workspaceName ?? ''
      }
    ]
    if (liquidQuery === null) return []
    const q = liquidQuery.toLowerCase()
    return items.filter((i) => i.key.toLowerCase().includes(q) || i.label.toLowerCase().includes(q))
  }, [conversationId, defaultSubject, liquidContext, liquidQuery, t])

  const filteredEmojis = useMemo(() => {
    if (emojiQuery === null) return []
    const q = emojiQuery.toLowerCase()
    return SUPPORT_EMOJIS.filter((e) => e.key.includes(q))
  }, [emojiQuery])

  const filteredMembers = useMemo(() => {
    if (mentionQuery === null) return []
    const q = mentionQuery.toLowerCase()
    return members
      .filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      .slice(0, 6)
  }, [members, mentionQuery])

  function insertTriggerReplacement(triggerLen: number, replacement: string) {
    if (!editor) return
    const to = editor.state.selection.from
    const from = Math.max(1, to - triggerLen)
    editor.chain().focus().deleteRange({ from, to }).insertContent(replacement).run()
    setSlashQuery(null)
    setHashQuery(null)
    setMacroMenuOpen(false)
    setMacroSearch('')
    setLiquidQuery(null)
    setEmojiQuery(null)
    setMentionQuery(null)
  }

  function handleInsertMacro(macro: MacroDto, fromTrigger = true) {
    const rendered = interpolateMacroBody(macro.bodyMarkdown)
    if (fromTrigger) {
      insertTriggerReplacement((slashQuery?.length ?? 0) + 1, rendered)
    } else if (editor) {
      editor.chain().focus().insertContent(rendered).run()
    }
    setMacroMenuOpen(false)
  }

  async function handleRunMacro(macro: MacroDto, fromTrigger = true) {
    if (fromTrigger) {
      insertTriggerReplacement((hashQuery?.length ?? 0) + 1, '')
    }
    setMacroMenuOpen(false)
    try {
      await runMacroOnConversation(workspaceId, macro.id, conversationId)
      toast.success(t`Macro executed`, macro.title)
    } catch (error) {
      toast.error(
        t`Macro failed`,
        error instanceof Error ? error.message : t`Unable to execute macro`
      )
    }
  }

  macroKeyHandlerRef.current = (event: KeyboardEvent) => {
    const isMacroPopoverActive =
      (hashQuery !== null || slashQuery !== null) && filteredMacros.length > 0
    if (!isMacroPopoverActive) return false
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setMacroHighlightIndex((i) => (i + 1) % filteredMacros.length)
      return true
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setMacroHighlightIndex((i) => (i - 1 + filteredMacros.length) % filteredMacros.length)
      return true
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      const selected = filteredMacros[macroHighlightIndex] ?? filteredMacros[0]
      if (!selected) return false
      event.preventDefault()
      if (hashQuery !== null) void handleRunMacro(selected, true)
      else handleInsertMacro(selected, true)
      return true
    }
    return false
  }

  async function handleSubmit(resolveAfterSend = false) {
    if (!editor || isSending) return
    const markdown = htmlToMarkdown(editor.getHTML())
    if (!markdown && pendingAttachments.length === 0) return

    stopTyping()
    try {
      await onSend({
        bodyMarkdown: markdown || '(attachment)',
        visibility: composerMode === 'note' ? 'internal' : 'public',
        attachmentIds: pendingAttachments.map((a) => a.id),
        ...(replyTo ? { replyToEventId: replyTo.id } : {}),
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
    } catch (error) {
      toast.error(
        t`Failed to send message`,
        error instanceof Error ? error.message : t`Please try again.`
      )
    }
  }

  submitRef.current = (resolveAfterSend = false) => {
    void handleSubmit(resolveAfterSend)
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
      const msg = error instanceof Error ? error.message : t`Copilot draft failed`
      setCopilotError(msg)
      toast.error(t`Copilot draft failed`, msg)
    } finally {
      setIsGeneratingCopilot(false)
    }
  }

  async function handleEditorAssist(action: AiEditorAction) {
    if (!editor || isAssistingEditor) return
    setEditorAiOpen(false)
    const currentText = htmlToMarkdown(editor.getHTML())
    if (action !== 'summarize_thread' && !currentText.trim()) {
      toast.error(t`Editor AI`, t`Write a draft first before transforming it.`)
      return
    }
    setIsAssistingEditor(true)
    try {
      const res = await runEditorAssistApi({
        workspaceId,
        action,
        text: currentText,
        conversationId
      })
      if (action === 'summarize_thread') {
        setComposerMode('note')
        editor.commands.setContent(markdownToEditorHtml(res.resultMarkdown))
        setDraft(conversationId, 'note', editor.getHTML())
      } else {
        editor.commands.setContent(markdownToEditorHtml(res.resultMarkdown))
        setDraft(conversationId, composerMode, editor.getHTML())
      }
      editor.commands.focus('end')
    } catch (error) {
      toast.error(
        t`Editor AI failed`,
        error instanceof Error
          ? error.message
          : t({ message: 'Try again.', comment: 'Short retry error fallback' })
      )
    } finally {
      setIsAssistingEditor(false)
    }
  }

  async function handleTranslateAndSend() {
    if (!editor || isSending || isTranslatingSend) return
    const markdown = htmlToMarkdown(editor.getHTML())
    if (!markdown.trim()) return
    setIsTranslatingSend(true)
    try {
      const translated = await translateTextApi({
        workspaceId,
        text: markdown,
        conversationId,
        targetLocale: contactLocale || 'en'
      })
      stopTyping()
      await onSend({
        bodyMarkdown: translated.translatedText,
        visibility: 'public',
        attachmentIds: pendingAttachments.map((a) => a.id),
        ...(replyTo ? { replyToEventId: replyTo.id } : {}),
        ...(isEmailChannel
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
      toast.success(
        t({
          message: `Translated to ${translated.targetLocale} & sent`,
          comment: 'Toast after translating and sending message to target locale'
        })
      )
    } catch (error) {
      toast.error(
        t`Translate & Send failed`,
        error instanceof Error
          ? error.message
          : t({ message: 'Try again.', comment: 'Short retry error fallback' })
      )
    } finally {
      setIsTranslatingSend(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDraggingFile(false)
    const files = Array.from(event.dataTransfer.files ?? [])
    if (files.length > 0) void uploadFiles(files)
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
          aria-label={t`Message composer`}
          onDragOver={(e) => {
            e.preventDefault()
            setIsDraggingFile(true)
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          className={cn(
            'relative overflow-visible rounded-xl border transition-[border-color,background-color] duration-150 surface-elevated',
            isDraggingFile
              ? 'border-primary bg-primary-subtle/30'
              : isNote
                ? 'border-warning/45 bg-warning-subtle/30'
                : 'border-border/90 bg-card'
          )}
        >
          {/* Macro, Runner (#), Liquid ({{), Emoji (:), & Mention Popovers */}
          {hashQuery !== null && filteredMacros.length > 0 ? (
            <div
              role="listbox"
              aria-label={t`Run macro`}
              className="popover-enter absolute bottom-full left-3 z-20 mb-2 w-88 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <div className="flex items-center justify-between px-2 py-1">
                <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Run Macro (#)</Trans>
                </p>
                <span className="font-mono text-[10px] text-subtle-foreground">↑↓ ↵</span>
              </div>
              {filteredMacros.map((macro, idx) => (
                <button
                  key={macro.id}
                  type="button"
                  role="option"
                  aria-selected={idx === macroHighlightIndex}
                  onMouseEnter={() => setMacroHighlightIndex(idx)}
                  onClick={() => void handleRunMacro(macro, true)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground',
                    idx === macroHighlightIndex ? 'bg-accent' : 'hover:bg-accent'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{macro.title}</span>
                    {macro.actions.length > 0 ? (
                      <span className="font-mono text-[10px] text-subtle-foreground">
                        +{macro.actions.length} {macro.actions.length === 1 ? 'action' : 'actions'}
                      </span>
                    ) : null}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-primary-subtle px-1.5 py-0.5 font-mono type-micro text-primary-text">
                    <Play className="h-2.5 w-2.5" />
                    <Trans comment="Action badge to execute a macro">Run</Trans>
                  </span>
                </button>
              ))}
            </div>
          ) : slashQuery !== null && filteredMacros.length > 0 ? (
            <div
              role="listbox"
              aria-label={t`Insert macro`}
              className="popover-enter absolute bottom-full left-3 z-20 mb-2 w-88 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <div className="flex items-center justify-between px-2 py-1">
                <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Insert Macro (/)</Trans>
                </p>
                <span className="font-mono text-[10px] text-subtle-foreground">↑↓ ↵</span>
              </div>
              {filteredMacros.map((macro, idx) => (
                <button
                  key={macro.id}
                  type="button"
                  role="option"
                  aria-selected={idx === macroHighlightIndex}
                  onMouseEnter={() => setMacroHighlightIndex(idx)}
                  onClick={() => handleInsertMacro(macro, true)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground',
                    idx === macroHighlightIndex ? 'bg-accent' : 'hover:bg-accent'
                  )}
                >
                  <span className="truncate font-medium">{macro.title}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {macro.actions.length > 0 ? (
                      <span className="font-mono text-[10px] text-primary-text">
                        +{macro.actions.length}
                      </span>
                    ) : null}
                    {macro.shortcut ? (
                      <span className="font-mono type-micro text-subtle-foreground">
                        /{macro.shortcut}
                      </span>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
          ) : macroMenuOpen ? (
            <div
              role="dialog"
              aria-label={t`Browse macros`}
              className="popover-enter absolute bottom-full left-3 z-20 mb-2 w-96 overflow-hidden rounded-xl border border-border/90 bg-popover p-2 shadow-overlay space-y-2"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                  <Trans>Macros</Trans>
                </p>
                <button
                  type="button"
                  aria-label={t`Close macros menu`}
                  onClick={() => setMacroMenuOpen(false)}
                  className="cursor-pointer rounded p-0.5 text-subtle-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={macroSearch}
                onChange={(e) => setMacroSearch(e.target.value)}
                placeholder={t`Search macros...`}
                className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <div className="max-h-56 overflow-y-auto space-y-1">
                {browsableMacros.length === 0 ? (
                  <p className="py-4 text-center text-xs text-subtle-foreground">
                    <Trans>No macros available. Create macros under Automation → Macros.</Trans>
                  </p>
                ) : (
                  browsableMacros.map((macro) => (
                    <div
                      key={macro.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {macro.title}
                          </span>
                          {macro.shortcut ? (
                            <span className="font-mono text-[10px] text-subtle-foreground">
                              /{macro.shortcut}
                            </span>
                          ) : null}
                        </div>
                        {macro.bodyMarkdown ? (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {macro.bodyMarkdown}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {macro.bodyMarkdown ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="xs"
                            onClick={() => handleInsertMacro(macro, false)}
                          >
                            <Trans comment="Button inserting macro text into composer draft">
                              Insert
                            </Trans>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => void handleRunMacro(macro, false)}
                        >
                          <Play className="h-2.5 w-2.5" />
                          <Trans comment="Button immediately sending and executing a macro">
                            Run
                          </Trans>
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : liquidQuery !== null && liquidVariables.length > 0 ? (
            <div
              role="listbox"
              aria-label={t`Insert variable`}
              className="absolute bottom-full left-3 z-20 mb-2 w-80 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <p className="px-2 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans comment="Heading for Liquid template variables popover">
                  Variables (&#123;&#123;)
                </Trans>
              </p>
              {liquidVariables.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    insertTriggerReplacement(
                      (liquidQuery?.length ?? 0) + 2,
                      item.value || `{{${item.key}}}`
                    )
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                >
                  <span className="font-mono text-xs text-primary-text">{`{{${item.key}}}`}</span>
                  <span className="truncate type-micro text-subtle-foreground">
                    {item.value || item.label}
                  </span>
                </button>
              ))}
            </div>
          ) : emojiQuery !== null && filteredEmojis.length > 0 ? (
            <div
              role="listbox"
              aria-label={t`Insert emoji`}
              className="absolute bottom-full left-3 z-20 mb-2 w-64 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <p className="px-2 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans comment="Heading for emoji autocomplete popover">Emoji</Trans>
              </p>
              {filteredEmojis.map((em) => (
                <button
                  key={em.key}
                  type="button"
                  onClick={() =>
                    insertTriggerReplacement((emojiQuery?.length ?? 0) + 1, `${em.char} `)
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                >
                  <span>{em.char}</span>
                  <span className="font-mono type-micro text-subtle-foreground">:{em.key}:</span>
                </button>
              ))}
            </div>
          ) : mentionQuery !== null && filteredMembers.length > 0 ? (
            <div
              role="listbox"
              aria-label={t`Mention teammate`}
              className="absolute bottom-full left-3 z-20 mb-2 w-72 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <p className="px-2 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans>Mention Teammate</Trans>
              </p>
              {filteredMembers.map((member) => (
                <button
                  key={member.userId}
                  type="button"
                  onClick={() =>
                    insertTriggerReplacement(
                      (mentionQuery?.length ?? 0) + 1,
                      `@[${member.userId}] `
                    )
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                >
                  <span className="truncate font-medium">{member.name}</span>
                  <span className="truncate font-mono type-micro text-subtle-foreground">
                    {member.role}
                  </span>
                </button>
              ))}
            </div>
          ) : emojiMenuOpen ? (
            <div
              role="listbox"
              aria-label={t`Emoji picker`}
              className="absolute bottom-full left-3 z-20 mb-2 flex flex-wrap gap-1 rounded-xl border border-border/90 bg-popover p-2 shadow-overlay"
            >
              {SUPPORT_EMOJIS.map((em) => (
                <button
                  key={em.key}
                  type="button"
                  onClick={() => {
                    editor?.chain().focus().insertContent(`${em.char} `).run()
                    setEmojiMenuOpen(false)
                  }}
                  title={`:${em.key}:`}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-sm hover:bg-accent"
                >
                  {em.char}
                </button>
              ))}
            </div>
          ) : editorAiOpen ? (
            <div
              role="menu"
              aria-label={t`Editor AI actions`}
              className="absolute bottom-full left-3 z-20 mb-2 w-52 overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-overlay"
            >
              <p className="px-2 py-1 type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
                <Trans>Editor AI</Trans>
              </p>
              {EDITOR_AI_ACTIONS.map((item) => (
                <button
                  key={item.action}
                  type="button"
                  onClick={() => void handleEditorAssist(item.action)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-accent"
                >
                  <span>{t(item.label)}</span>
                </button>
              ))}
            </div>
          ) : null}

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
                <Trans comment="Composer tab for customer-visible reply">Public Reply</Trans>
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
                <Trans comment="Composer tab for internal agent-only note">Internal Note</Trans>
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
                    <Trans comment="Tab to edit email reply">Write</Trans>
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
                    <Trans comment="Tab to preview rendered email reply">Preview</Trans>
                  </button>
                </div>
              ) : null}

              <span className="hidden sm:inline type-micro text-subtle-foreground">
                {isNote ? (
                  <Trans>Private to workspace agents</Trans>
                ) : isEmailChannel ? (
                  <Trans>Delivered via Email</Trans>
                ) : (
                  <Trans>Delivered live to customer</Trans>
                )}
              </span>
            </div>
          </div>

          {replyTo ? (
            <div className="mx-3 mt-2 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/60 px-2.5 py-1.5 type-caption">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-foreground">
                  <Trans comment="Banner showing who the quoted reply is addressed to">
                    Replying to {replyTo.author}
                  </Trans>
                </div>
                <div className="truncate text-subtle-foreground">{replyTo.excerpt}</div>
              </div>
              <button
                type="button"
                onClick={onClearReply}
                aria-label={t`Cancel reply`}
                className="cursor-pointer text-subtle-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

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
              bodyMarkdown={
                editor ? htmlToMarkdown(editor.getHTML()) : htmlToMarkdown(currentDraft)
              }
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
                      src={buildApiUrl(att.url)}
                      alt={att.filename}
                      className="h-4 w-4 rounded object-cover"
                    />
                  ) : null}
                  <span className="max-w-40 truncate">{att.filename}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    aria-label={t({
                      message: `Remove ${att.filename}`,
                      comment: 'ARIA label for button removing a pending attachment'
                    })}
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
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length > 0) void uploadFiles(files)
                  e.target.value = ''
                }}
              />

              {!isPreviewMode && editor ? (
                <div className="mr-1 hidden sm:flex items-center gap-0.5 border-r border-border/70 pr-2">
                  <button
                    type="button"
                    aria-label={t({
                      message: 'Bold',
                      comment: 'ARIA label for bold text formatting button'
                    })}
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
                    aria-label={t({
                      message: 'Italic',
                      comment: 'ARIA label for italic text formatting button'
                    })}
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
                    aria-label={t`Inline code`}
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
                    aria-label={t`Bullet list`}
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
                    aria-label={t`Numbered list`}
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
                    aria-label={t({
                      message: 'Quote',
                      comment: 'ARIA label for blockquote formatting button'
                    })}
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
                  {isGeneratingCopilot ? (
                    <Trans comment="Button state while Copilot generates a draft">
                      Drafting...
                    </Trans>
                  ) : (
                    <Trans comment="Composer button to generate AI Copilot reply draft">
                      Copilot
                    </Trans>
                  )}
                </Button>
              ) : null}

              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isAssistingEditor}
                onClick={() => setEditorAiOpen((prev) => !prev)}
                aria-label={t`Editor AI`}
                data-testid="editor-ai-button"
              >
                <Wand2 className="h-3 w-3" />
                {isAssistingEditor ? (
                  <Trans comment="Button state while Editor AI rewrites text">Rewriting...</Trans>
                ) : (
                  <Trans comment="Composer button opening Editor AI rewrite menu">AI Edit</Trans>
                )}
              </Button>

              <Button
                type="button"
                variant={macroMenuOpen ? 'secondary' : 'ghost'}
                size="xs"
                onClick={() => {
                  setMacroMenuOpen((prev) => !prev)
                  setEmojiMenuOpen(false)
                  setEditorAiOpen(false)
                }}
                aria-label={t`Browse macros`}
                title={t`Macros (/ to insert, # to run)`}
              >
                <Zap className="h-3 w-3" />
                <span className="hidden sm:inline">
                  <Trans comment="Composer toolbar button opening the macros browser">Macros</Trans>
                </span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setEmojiMenuOpen((prev) => !prev)}
                aria-label={t`Insert emoji`}
              >
                <Smile className="h-3 w-3" />
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-3 w-3" />
                {isUploading ? (
                  <Trans comment="Button state while uploading file attachment">Uploading...</Trans>
                ) : (
                  <Trans comment="Composer button to attach a file">Attach</Trans>
                )}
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
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isSending || isTranslatingSend}
                    onClick={() => void handleTranslateAndSend()}
                    title={t({
                      message: `Translate to ${contactLocale} and send`,
                      comment: 'Tooltip showing target language code before sending'
                    })}
                  >
                    <Languages className="h-3 w-3" />
                    {isTranslatingSend ? (
                      <Trans comment="Button state while translating reply">Translating...</Trans>
                    ) : (
                      <Trans comment="Button translating message into contact locale code">
                        Translate ({contactLocale})
                      </Trans>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={isSending}
                    onClick={() => void handleSubmit(true)}
                  >
                    <Trans>Send &amp; Resolve</Trans>
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                size="xs"
                disabled={isSending}
                onClick={() => void handleSubmit(false)}
              >
                <Send className="h-3 w-3" />
                {isNote ? (
                  <Trans>Add Note</Trans>
                ) : (
                  <Trans comment="Primary button sending reply in composer">Send</Trans>
                )}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
