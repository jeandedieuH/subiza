import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { previewEmailReply } from '@/lib/api'

interface EmailPreviewPaneProps {
  workspaceId: string
  subject: string
  bodyMarkdown: string
}

export function EmailPreviewPane({ workspaceId, subject, bodyMarkdown }: EmailPreviewPaneProps) {
  const [format, setFormat] = useState<'html' | 'text'>('html')

  const previewQuery = useQuery({
    queryKey: ['email-preview', workspaceId, subject, bodyMarkdown],
    queryFn: () =>
      previewEmailReply({
        workspaceId,
        data: { subject: subject || 'Support Reply', bodyMarkdown }
      }),
    enabled: Boolean(workspaceId && bodyMarkdown.trim().length > 0)
  })

  if (!bodyMarkdown.trim()) {
    return (
      <div className="flex h-44 items-center justify-center px-3 text-xs text-subtle-foreground">
        Write a message to preview the React Email layout.
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-border bg-card px-3 py-1">
        <span className="type-micro text-subtle-foreground">React Email Render Preview</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFormat('html')}
            className={`rounded px-1.5 py-0.5 type-micro font-medium ${
              format === 'html' ? 'bg-accent text-accent-foreground' : 'text-subtle-foreground'
            }`}
          >
            HTML
          </button>
          <button
            type="button"
            onClick={() => setFormat('text')}
            className={`rounded px-1.5 py-0.5 type-micro font-medium ${
              format === 'text' ? 'bg-accent text-accent-foreground' : 'text-subtle-foreground'
            }`}
          >
            Markdown / Text
          </button>
        </div>
      </div>

      {previewQuery.isLoading ? (
        <div className="flex h-44 items-center justify-center text-xs text-subtle-foreground">
          Rendering React Email preview...
        </div>
      ) : previewQuery.error ? (
        <div className="p-3 text-xs text-destructive">
          {previewQuery.error instanceof Error
            ? previewQuery.error.message
            : 'Preview failed to render'}
        </div>
      ) : format === 'html' ? (
        <iframe
          title="React Email HTML Preview"
          srcDoc={previewQuery.data?.html ?? ''}
          sandbox=""
          className="h-52 w-full border-0 bg-white"
        />
      ) : (
        <pre className="h-52 overflow-y-auto whitespace-pre-wrap p-3 font-mono type-caption text-muted-foreground">
          {previewQuery.data?.text ?? bodyMarkdown}
        </pre>
      )}
    </div>
  )
}
